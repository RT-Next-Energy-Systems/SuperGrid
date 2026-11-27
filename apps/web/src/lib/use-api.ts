import { useCallback, useEffect, useRef, useState } from "react";
import { type ApiError, api } from "./api";

export type Loadable<T> =
  | { status: "loading" }
  | { status: "error"; error: ApiError; httpStatus: number }
  | { status: "ready"; data: T };

/** GET 資料並提供 reload。path 為 null 時不載入。 */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  const seq = useRef(0);

  const reload = useCallback(async () => {
    // 先推進序號再檢查 path：path 變成 null 時，還沒回來的舊請求也要作廢，不能晚到後蓋掉狀態。
    const id = ++seq.current;
    if (!path) return;
    const res = await api<T>("GET", path);
    if (id !== seq.current) return;
    setState(res.ok ? { status: "ready", data: res.data } : { status: "error", error: res.error, httpStatus: res.status });
  }, [path]);

  useEffect(() => {
    setState({ status: "loading" });
    void reload();
  }, [reload]);

  return { state, reload, setState };
}

/** 背景定期重新整理（例如 Issue 建立後等待 GitHub 回寫）。 */
export function useInterval(callback: () => void, ms: number | null) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}
