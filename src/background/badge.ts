/**
 * 录制中的工具栏角标。
 *
 * 静态标志保持「空心印框 + 实心 R」不变；只在真正录制时用角标把「这个扩展正在录」
 * 说出来。朱砂是 design.md 里的 tertiary 语义色，与录制 HUD 同一含义，
 * 不做品牌色（identity.md §6）。Chrome badge 最多 4 个字符，"REC" 正好。
 */

const REC_COLOR = "#9C4145";

export function setRecordingBadge(active: boolean): void {
  void chrome.action.setBadgeText({ text: active ? "REC" : "" });
  if (active) {
    void chrome.action.setBadgeBackgroundColor({ color: REC_COLOR });
  }
}
