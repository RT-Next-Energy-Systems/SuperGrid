// 專案釘選（OVR-8，Issue #37）：依裝置存在瀏覽器的 localStorage，不寫到伺服器。
import { useSyncExternalStore } from "react";

const KEY = "sg:pinned-projects";
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

let current = read();

export function togglePin(projectId: string) {
  current = current.includes(projectId) ? current.filter((id) => id !== projectId) : [...current, projectId];
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* 無痕模式 */
  }
  listeners.forEach((l) => l());
}

export function usePinnedProjects(): ReadonlySet<string> {
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
  return new Set(snap);
}
