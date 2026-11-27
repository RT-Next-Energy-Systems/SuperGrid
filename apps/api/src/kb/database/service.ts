// 資料庫服務（KB-14、ADR 0015）：資料庫、屬性、列、檢視與查詢。權限一律沿用知識庫空間（KB-5）。
// 依職責拆成子模組；呼叫端一律從這裡匯入。
export * from "./core.js";
export * from "./properties.js";
export * from "./rows.js";
export * from "./views.js";
export * from "./read.js";
