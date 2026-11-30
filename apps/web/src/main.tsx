import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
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

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
