// 主題（design.md 第 3 節）：預設跟隨系統，以 [data-theme] 切換。偏好只存在本機瀏覽器。
export type Theme = "system" | "light" | "dark";

export function readTheme(): Theme {
  try {
    const v = localStorage.getItem("sg:theme");
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === "system") localStorage.removeItem("sg:theme");
    else localStorage.setItem("sg:theme", theme);
  } catch {
    /* 無痕模式 */
  }
}
