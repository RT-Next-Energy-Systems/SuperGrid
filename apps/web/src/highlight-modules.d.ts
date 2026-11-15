// highlight.js 的單一語言模組沒有各自的型別宣告；它們都是 LanguageFn（pages/kb/highlight.ts）。
declare module "highlight.js/lib/languages/*" {
  import type { LanguageFn } from "highlight.js";
  const language: LanguageFn;
  export default language;
}
