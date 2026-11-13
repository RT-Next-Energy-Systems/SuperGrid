// 主題（design.md 第 3 節）：預設跟隨系統，以 <html> 的 .dark class 切換（與 Circle 相同）。偏好只存在本機瀏覽器。
export type Theme = "system" | "light" | "dark";

const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
let current: Theme = "system";

export function readTheme(): Theme {
  try {
    const v = localStorage.getItem("sg:theme");
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function isDark() {
  return document.documentElement.classList.contains("dark");
}

function paint() {
  document.documentElement.classList.toggle("dark", current === "dark" || (current === "system" && Boolean(media?.matches)));
}

media?.addEventListener("change", paint);

export function applyTheme(theme: Theme) {
  current = theme;
  paint();
  try {
    if (theme === "system") localStorage.removeItem("sg:theme");
    else localStorage.setItem("sg:theme", theme);
  } catch {
    /* 無痕模式 */
  }
}
