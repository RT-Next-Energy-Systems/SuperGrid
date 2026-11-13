// 頁面樹有變動（新增、移動、刪除、改名）時通知側邊欄重新載入。
const EVENT = "supergrid:kb-tree";

export function notifyTreeChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function onTreeChanged(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
