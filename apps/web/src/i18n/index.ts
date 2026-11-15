import type { ApiError } from "../lib/api";
import { type MessageKey, zhTW } from "./zh-TW";

const messages: Record<string, string> = zhTW;

/** 取得字串並代入 `{name}` 形式的參數。 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const text = messages[key] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
}

/** 動態組出的鍵（例如 `task.status.${status}`）；字串表沒有時回傳 fallback。 */
export function tx(key: string, fallback = key, params?: Record<string, string | number>): string {
  return key in messages ? t(key as MessageKey, params) : fallback;
}

/** 權限鍵的顯示名稱；字串表沒有的鍵直接顯示鍵名。 */
export function permissionLabel(key: string): string {
  return tx(`perm.${key}`, key);
}

/** 把 API 錯誤碼轉成一句說明（design.md 第 9 節）。 */
export function errorMessage(err: ApiError & { tab?: string; field?: string }): string {
  switch (err.error) {
    case "forbidden":
      return t("error.forbidden", { permission: (err.permissions ?? []).map(permissionLabel).join("、") });
    case "permission_not_held":
      return t("error.permission_not_held", { keys: (err.keys ?? []).map(permissionLabel).join("、") });
    case "page_locked":
      return t("error.page_locked");
    case "tab_forbidden":
      return t("error.tab_forbidden", { tab: tx(`tab.${err.tab}`, err.tab ?? "") });
    case "invalid_input":
      if (err.field === "repoId") return t("error.invalid_input.repoId");
      if (err.field === "siteUrl" || err.field === "apiKey" || err.field === "stream") return t(`error.zulip.${err.field}` as const);
      if (err.field === "webhookUrl") return t("error.invalid_input.webhookUrl");
      if (err.field === "name") return t("error.invalid_input.name");
      return t("error.invalid_input");
    default:
      return tx(`error.${err.error}`, t("error.unknown"));
  }
}
