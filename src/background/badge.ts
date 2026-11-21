/**
 * 录制中的工具栏角标。
 *
 * 静态标志保持「实心方印 + 挖空 R」不变；只在真正录制时用角标把「这个扩展正在录」
 * 说出来。朱砂是 design.md 里的 tertiary 语义色，与录制 HUD 同一含义，
 * 不做品牌色（identity.md）。Chrome badge 最多 4 个字符，"REC" 正好。
 * 这里不能用 CSS 变量，故与 src/ui/tokens.css 的 --tertiary 保持同值。
 */

const REC_COLOR = "#a93f44";

export function setRecordingBadge(active: boolean): void {
  void chrome.action.setBadgeText({ text: active ? "REC" : "" });
  if (active) {
    void chrome.action.setBadgeBackgroundColor({ color: REC_COLOR });
  }
}
