/**
 * offscreen document：录制真正发生的地方。
 *
 * service worker 不能持有 MediaStream，扩展弹窗又会在用户点页面时关闭，
 * 所以流与 MediaRecorder 留在这个没有界面的扩展页面里。录制分片边录边写进
 * IndexedDB（每 2 MB 一次），内存只留一小段缓冲，长录制不会撑爆内存。
 * 成品 Blob 也直接写进扩展自己的 IndexedDB，消息只回传元数据。
 */

import { MSG, onMessages, send } from "../shared/messages";
import type { RecStartPayload, RecStartedReply, StatusPayload } from "../shared/messages";
import {
  appendChunk,
  clearChunks,
  downloadBlob,
  putItem,
  putThumb,
  readChunks,
} from "../shared/db";
import type { StoredItem } from "../shared/types";
import { videoThumb } from "../capture/thumbnail";
import { resolveAudioPlan } from "../recorder/audio-plan";
import { MP4_MIME } from "../shared/settings";

let current: RecStartPayload | null = null;
let activeItemId = "";
let pendingPermission = false;
let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
/** 内存里只留一小段缓冲，攒够 2 MB 就写进 IndexedDB。 */
let buffer: Blob[] = [];
let bufferBytes = 0;
let chunkIndex = 0;
let flushChain: Promise<void> = Promise.resolve();
const FLUSH_THRESHOLD = 2 * 1024 * 1024;
let startedAt = 0;
let pausedAt = 0;
let pausedMs = 0;
let heartbeat: number | undefined;
let discarded = false;
let cropCleanup: (() => void) | null = null;
let mimeType = "video/webm";
let autoStopTimer: number | null = null;
/** 倒计时 / release 都靠它中止，避免定时器晚一步把已释放的 recorder 启动。 */
let cancelPendingStart = false;

function pickMimeType(format: "webm" | "mp4"): string {
  if (format === "mp4" && MediaRecorder.isTypeSupported(MP4_MIME)) return MP4_MIME;
  const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "video/webm";
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "长卷";
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 倒计时在 offscreen 里跑；service worker 会休眠，定时器不可靠。 */
async function runCountdown(payload: RecStartPayload): Promise<boolean> {
  const seconds = payload.countdownSec;
  if (seconds <= 0) return true;
  for (let left = seconds; left >= 1; left -= 1) {
    await send(MSG.BG_COUNTDOWN, { secondsLeft: left, itemId: payload.itemId });
    await delay(1000);
    if (cancelPendingStart || current !== payload) return false;
  }
  return !cancelPendingStart;
}

/** 框选录制：把标签页流按矩形裁切后再录，输出的视频就是精确尺寸。 */
async function cropTabStream(
  input: MediaStream,
  payload: RecStartPayload,
  frameRate: 30 | 60,
): Promise<MediaStream> {
  const rect = payload.rect!;
  const dpr = payload.dpr || 1;
  const video = document.createElement("video");
  video.srcObject = input;
  video.muted = true;
  await video.play();
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建裁切画布");
  let raf = 0;
  const draw = () => {
    context.drawImage(
      video,
      rect.x * dpr,
      rect.y * dpr,
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  cropCleanup = () => {
    cancelAnimationFrame(raf);
    video.pause();
    video.srcObject = null;
    for (const track of input.getTracks()) track.stop();
    cropCleanup = null;
  };
  const output = canvas.captureStream(frameRate);
  for (const track of input.getAudioTracks()) output.addTrack(track);
  return output;
}

/** 麦克风是独立的一路，和"页面声音 / 系统音频"分开请求。 */
async function addMicrophone(stream: MediaStream): Promise<void> {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of mic.getAudioTracks()) stream.addTrack(track);
}

async function acquireStream(
  payload: RecStartPayload,
): Promise<{ stream: MediaStream; warnings: string[] }> {
  const plan = resolveAudioPlan(payload.source, payload.audio);
  const warnings: string[] = [];
  let stream: MediaStream;

  if (payload.source === "screen") {
    // 系统选择器由浏览器弹出；这里不承诺"一键开录"（design.md P9）。
    // audio: true 请求的是系统 / 被共享标签页的音频，不是麦克风。
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: payload.frameRate },
      audio: plan.systemAudio,
    });
  } else {
    if (!payload.streamId) throw new Error("缺少标签页画面流");
    const constraints = {
      video: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: payload.streamId,
          maxFrameRate: payload.frameRate,
        },
      },
      audio: plan.systemAudio
        ? { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: payload.streamId } }
        : false,
    } as unknown as MediaStreamConstraints;
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  }

  if (plan.microphone) {
    try {
      await addMicrophone(stream);
    } catch (error) {
      warnings.push(`麦克风没打开：${String(error)}`);
    }
  }

  // FR-R12：用户要了声音却没拿到音轨，明确说出来，不静默产出无声视频
  if (payload.audio !== "off" && stream.getAudioTracks().length === 0) {
    warnings.push(
      plan.systemAudio ? "没录到页面声音（页面可能无声或系统未共享音频）" : "没录到麦克风声音",
    );
  }

  if (payload.source === "region" && payload.rect) {
    stream = await cropTabStream(stream, payload, payload.frameRate);
  }
  return { stream, warnings };
}

async function flush(): Promise<void> {
  if (buffer.length === 0 || !activeItemId) return;
  const itemId = activeItemId;
  const pending = buffer;
  buffer = [];
  bufferBytes = 0;
  for (const blob of pending) {
    await appendChunk(itemId, chunkIndex, blob);
    chunkIndex += 1;
  }
}

function queueFlush(): void {
  flushChain = flushChain
    .then(() => flush())
    .catch(() => {
      // 落盘失败不应打断录制；结束时 readChunks 会暴露缺片
    });
}

async function release(): Promise<void> {
  if (autoStopTimer !== null) {
    window.clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
  window.clearInterval(heartbeat);
  cancelPendingStart = true;
  cropCleanup?.();
  for (const track of stream?.getTracks() ?? []) track.stop();
  stream = null;
  recorder = null;
  current = null;
  activeItemId = "";
  buffer = [];
  bufferBytes = 0;
  chunkIndex = 0;
  flushChain = Promise.resolve();
}

async function finish(): Promise<void> {
  const payload = current;
  if (!payload) return;
  const durationMs = Math.max(0, (pausedAt || Date.now()) - startedAt - pausedMs);
  const videoTrack = stream?.getVideoTracks()[0];
  const settings = videoTrack?.getSettings();
  const width = Math.round(settings?.width ?? 0);
  const height = Math.round(settings?.height ?? 0);

  const wasDiscarded = discarded;
  current = null;

  await flushChain;
  await flush();
  const parts = await readChunks(payload.itemId);
  const blob = new Blob(parts, { type: mimeType });
  await clearChunks(payload.itemId);

  if (!wasDiscarded && !blob.size) throw new Error("没有录到画面，请重试");
  if (!wasDiscarded && blob.size > 0) {
    const item: StoredItem = {
      id: payload.itemId,
      kind: "video",
      name: payload.title,
      createdAt: Date.now(),
      width: Math.max(1, width),
      height: Math.max(1, height),
      durationMs,
      blobs: [blob],
      size: blob.size,
      mime: blob.type || mimeType,
      source: payload.source,
    };
    await putItem(item);
    const poster = await videoThumb(blob, durationMs);
    if (poster) await putThumb(item.id, poster).catch(() => {});
    if (payload.quickMode) {
      const ext = item.mime.includes("mp4") ? "mp4" : "webm";
      downloadBlob(blob, `${safeName(item.name)}.${ext}`);
    }
    await send(MSG.BG_RECORD_DONE, {
      itemId: item.id,
      quickMode: payload.quickMode,
      durationMs,
      size: blob.size,
      mime: item.mime,
      width: item.width,
      height: item.height,
    });
  }
  await release();
}

async function ownsStart(itemId: string): Promise<boolean> {
  const status = await send<undefined, StatusPayload>(MSG.UI_STATUS).catch(() => null);
  return (
    status?.itemId === itemId &&
    (status.state === "starting" || status.state === "countdown" || status.state === "recording")
  );
}

/** 倒计时结束后才真正 start；中途停止 / 丢弃会作废旧 recorder。 */
async function startWithCountdown(
  payload: RecStartPayload,
  activeRecorder: MediaRecorder,
): Promise<void> {
  const proceed = await runCountdown(payload);
  if (!proceed || discarded || current !== payload || recorder !== activeRecorder) return;
  if (!(await ownsStart(payload.itemId))) {
    if (current === payload) await release();
    return;
  }
  if (discarded || current !== payload || recorder !== activeRecorder) return;
  startedAt = Date.now();
  pausedAt = 0;
  pausedMs = 0;
  activeRecorder.start(1000);
  // 录制及暂停期间维护 MV3 后台会话，停止时随录制资源释放。
  heartbeat = window.setInterval(() => void send(MSG.UI_STATUS), 20000);
  if (payload.countdownSec > 0)
    void send(MSG.BG_COUNTDOWN, { itemId: payload.itemId, secondsLeft: 0 });
  if (payload.autoStopSec > 0) {
    autoStopTimer = window.setTimeout(() => stop(), payload.autoStopSec * 1000);
  }
}

async function start(payload: RecStartPayload): Promise<RecStartedReply> {
  if (recorder || current || pendingPermission) {
    return { started: false, reason: "已有录制在进行" };
  }
  pendingPermission = true;
  try {
    mimeType = pickMimeType(payload.format);
    const acquired = await acquireStream(payload);
    stream = acquired.stream;
    // 浏览器许可弹窗可能晚于原页关闭；失效的请求不能开始录制。
    if (!(await ownsStart(payload.itemId))) {
      await release();
      return { started: false, reason: "录制已取消" };
    }
    current = payload;
    activeItemId = payload.itemId;
    buffer = [];
    bufferBytes = 0;
    chunkIndex = 0;
    flushChain = Promise.resolve();
    discarded = false;
    cancelPendingStart = false;
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: payload.bitrate,
      audioBitsPerSecond: 128_000,
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      buffer.push(event.data);
      bufferBytes += event.data.size;
      if (bufferBytes >= FLUSH_THRESHOLD) queueFlush();
    };
    recorder.onstop = () =>
      void finish().catch(async () => {
        await release();
        await send(MSG.BG_RECORD_ERROR, {
          itemId: payload.itemId,
          reason: "录制未保存，请检查本地空间后重试",
        });
      });
    recorder.onerror = () =>
      void send(MSG.BG_RECORD_ERROR, { itemId: payload.itemId, reason: "录制设备出错" });

    const activeRecorder = recorder;
    void startWithCountdown(payload, activeRecorder).catch(async () => {
      if (current !== payload) return;
      await release();
      await send(MSG.BG_RECORD_ERROR, { itemId: payload.itemId, reason: "录制未能开始，请重试" });
    });
    const [videoTrack] = stream.getVideoTracks();
    if (videoTrack) {
      videoTrack.addEventListener("ended", () => {
        if (activeRecorder.state !== "inactive") activeRecorder.stop();
      });
    }
    return {
      started: true,
      audioTracks: stream.getAudioTracks().length,
      warnings: acquired.warnings,
    };
  } catch (error) {
    await clearChunks(payload.itemId).catch(() => {});
    await release();
    return { started: false, reason: String(error) };
  } finally {
    pendingPermission = false;
  }
}

function stop(): void {
  if (recorder && recorder.state !== "inactive") {
    recorder.stop();
    return;
  }
  // 倒计时阶段还没有真正的录制；清掉待启动任务并让后台退出录制态。
  if (current && !discarded) {
    discarded = true;
    void send(MSG.BG_RECORD_ERROR, { itemId: current.itemId, reason: "录制已在倒计时中取消" });
  }
  void release();
}

onMessages(["rec:"], async (msg) => {
  switch (msg.type) {
    case MSG.REC_START:
      return start(msg.payload as RecStartPayload);
    case MSG.REC_STOP:
      stop();
      return { ok: true };
    case MSG.REC_PAUSE:
      if (recorder?.state === "recording") {
        pausedAt = Date.now();
        recorder.pause();
      }
      return { ok: true };
    case MSG.REC_RESUME:
      if (recorder?.state === "paused") {
        pausedMs += Date.now() - pausedAt;
        pausedAt = 0;
        recorder.resume();
      }
      return { ok: true };
    case MSG.REC_DISCARD:
      if (!current || current.itemId !== (msg.payload as { itemId?: string })?.itemId)
        return { ok: false };
      discarded = true;
      stop();
      return { ok: true };
    default:
      return null;
  }
});
