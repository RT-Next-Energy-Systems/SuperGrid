// 鍵盤共用判斷。

/**
 * 「確定」的 Enter：排除注音／拼音選字時用來確認候選字的 Enter。
 * Safari（含 iPad）在選字時送出 key === "Enter" 且 isComposing；部分瀏覽器改送 keyCode 229。
 */
export function isCommitEnter(e: { key: string; nativeEvent: { isComposing?: boolean; keyCode?: number } }): boolean {
  return e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229;
}
