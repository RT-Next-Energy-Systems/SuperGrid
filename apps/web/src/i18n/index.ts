import type { ApiError } from "../lib/api";
import { type MessageKey, zhTW } from "./zh-TW";

const messages: Record<MessageKey, string> = zhTW;

/** 取得字串並代入 `{name}` 形式的參數。 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const text = messages[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
}

/** 權限鍵的顯示名稱；字串表沒有的鍵直接顯示鍵名。 */
export function permissionLabel(key: string): string {
  const k = `perm.${key}` as MessageKey;
  return k in messages ? messages[k] : key;
}

/** 把 API 錯誤碼轉成一句說明（design.md 第 9 節）。 */
export function errorMessage(err: ApiError): string {
  switch (err.error) {
    case "forbidden":
      return t("error.forbidden", { permission: (err.permissions ?? []).map(permissionLabel).join("、") });
    case "permission_not_held":
      return t("error.permission_not_held", { keys: (err.keys ?? []).map(permissionLabel).join("、") });
    case "level":
    case "system_role":
    case "last_admin":
    case "self":
    case "name_taken":
    case "invalid_input":
    case "not_found":
      return t(`error.${err.error}`);
    default:
      return t("error.unknown");
  }
}
