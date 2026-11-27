/** 知識庫即時協作的 WebSocket 位址：與頁面同源，https 用 wss。 */
export function collabUrl() {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/collab`;
}
