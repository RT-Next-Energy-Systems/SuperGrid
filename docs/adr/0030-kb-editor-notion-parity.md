# 0030. 知識庫編輯器對齊 Notion：移除黏頂工具列，改浮動工具列、區塊把手與右側目錄軌

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/15 |
| 決策者 | 郭又寧 |
| 相關需求 | KB-1、KB-11、KB-39、KB-40 |
| 取代 | 部分取代 design.md 8.5 原本的「編輯器工具列」；補充 ADR 0003 |

## 背景

編輯區上方有一條黏頂的格式工具列（標題、粗體、斜體、清單、程式碼、圖片、嵌入資料庫），與頁面頂列疊成兩層，佔空間，也不是 Notion 的操作方式。缺少選字浮動欄、底線與螢光、區塊拖曳把手；Cmd/Ctrl+K 用 `window.prompt()`；複製與上下移動區塊只限第一層。

## 決策

1. 移除黏頂工具列。在線成員頭像與離線狀態移到頁面頂列（`PageView` 的 `PageBar`，來自 `KbEditor` 的 `onPresence`）；圖片與嵌入資料庫只留在「/」選單，拖放與貼上不變。
2. **選字浮動工具列**：`@tiptap/extension-bubble-menu`（MIT）經 `@tiptap/react/menus` 的 `BubbleMenu`；內容見 design.md 8.5。底線沿用 StarterKit 內建的 `Underline`，螢光用 `@tiptap/extension-highlight`（MIT）。連結在工具列內輸入，Cmd/Ctrl+K 開同一個輸入（`NotionKeys` 的 `onLink`），不再用 `window.prompt()`。
3. **區塊把手**：`@tiptap/extension-drag-handle-react`（MIT）加 `nested`，支援跨層拖曳；「＋」、「⋮⋮」與區塊選單是自己的 React 元件。觸控裝置不顯示（沒有滑過）。
4. Markdown 快捷以 StarterKit 與 TaskItem、Highlight 內建的輸入規則為主（`#`、`-`、`1.`、`[]`、反引號、`---`、`**`、`~~`、`==`），加上原有的 `>`（收合清單）與 `"`（引用）。複製（Mod-d）與移動（Mod-Shift-上下）改為作用在「游標所在的區塊」（清單項目、標註裡的段落等），不限第一層。
5. 標註改為 React 節點視圖，圖示是按鈕，點了開既有的 `EmojiPicker`；程式碼區塊改為節點視圖，右上有語言選單與複製鈕（`@tiptap/extension-code-block`，MIT）。語法上色（lowlight）沒有做：多 100KB 以上，且程式碼多為短片段；需要時再另開決策。
6. **右側目錄軌**（`OutlineRail.tsx`）：從編輯器 DOM 讀 H1–H3（`MutationObserver`），在內容欄右側以純線條呈現，細節見 design.md 8.5。手機與平板以頂列的「目錄」按鈕代替。
7. 授權：上列 Tiptap 套件皆為 MIT，已列入 THIRD_PARTY_NOTICES.md；實作自己寫，沒有複製 Docmost、Novel 的程式碼，只參考它們的互動（Docmost 是 AGPL-3.0，不能複製）。

## 後果

- 編輯區更乾淨，與 Notion 一致；頂列保持單條 44px。
- 編輯器路由的 JS 因為 Tiptap 的選單與把手增加，仍在路由層級延遲載入（實際大小看 `npm run build` 的輸出）。
- 把手與浮動工具列依賴 floating-ui（隨 Tiptap 套件安裝）。
- 浮動工具列在手機會與系統的選取選單重疊，位置由 floating-ui 翻轉；需在真實手機確認。

## 考慮過的替代方案

| 方案 | 為什麼沒採用 |
|---|---|
| 保留工具列但縮小 | 仍是兩層疊在一起，不符合 Notion 的操作方式 |
| 整套換成 Novel（Apache-2.0） | 會帶入另一組相依與樣式，與 Circle token 對不上；只參考互動 |
| 自己寫拖曳（ProseMirror 外掛） | 跨層拖曳的細節多，官方的 drag-handle 已處理 |
