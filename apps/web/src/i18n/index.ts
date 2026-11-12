import { type MessageKey, zhTW } from "./zh-TW";

const messages: Record<MessageKey, string> = zhTW;

/** 取得字串並代入 `{name}` 形式的參數。 */
export function t(key: MessageKey, params?: Record<string, string>): string {
  const text = messages[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}
