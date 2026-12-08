import "@kit/layer-order.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { UIProvider } from "@kit/UI";
import { App } from "./App";
import { G } from "./components/app/glyphs";
import "./index.css";
// RTnexen UI Kit（ADR 0055）：原封不動引入（kit 自己包在 @layer ui-kit，順序在 index.css 宣告）；更新 kit 時整個覆蓋 docs/design-system/。
import "@kit/ui.css";
import { initDevice } from "./lib/device";
import { initPwa } from "./lib/pwa";
import { initPrefs } from "./lib/prefs";
import { restoreFiltersOnLoad } from "./lib/router";
import { applyTheme, readTheme } from "./lib/theme";

applyTheme(readTheme());
initPrefs();
restoreFiltersOnLoad();
initDevice();
initPwa();

// 禁止縮放（原生 App 體感）：Safari 的手勢縮放與觸控板捏合、Ctrl+滾輪。
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });

// 焦點框只給鍵盤（Issue #68）：index.css 依 html[data-input] 在滑鼠／觸控之後不畫 :focus-visible 的框。
const setInput = (mode: "pointer" | "keyboard") => () => {
  document.documentElement.dataset.input = mode;
};
document.addEventListener("pointerdown", setInput("pointer"), true);
document.addEventListener("keydown", setInput("keyboard"), true);

// 底部面板下拉關閉：放手瞬間記下面板被拖下去的距離，讓關閉動畫從該處接著滑（index.css 的 sg-sheet-drag-out，Issue #84）。
document.addEventListener(
  "touchend",
  (e) => {
    const sheet = (e.target as Element | null)?.closest<HTMLElement>(".ui-sheet");
    if (!sheet) return;
    const ty = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
    if (ty > 0) sheet.style.setProperty("--sg-sheet-drag-y", `${ty}px`);
  },
  true,
);

// kit 內建圖示改用 SuperGrid 的語意圖示（CLAUDE.md 規則 11）；預設文字已是繁體中文，不必覆寫。
const KIT_ICONS = {
  close: <G.close aria-hidden />,
  search: <G.search aria-hidden />,
  back: <G.chevronLeft aria-hidden />,
  chevronDown: <G.chevronDown aria-hidden />,
  check: <G.check aria-hidden />,
};

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

createRoot(root).render(
  <StrictMode>
    <UIProvider locale="zh-Hant" icons={KIT_ICONS}>
      <App />
    </UIProvider>
  </StrictMode>,
);
