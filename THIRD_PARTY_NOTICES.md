# 第三方聲明

## Circle

SuperGrid 的介面以 Circle 為視覺與元件基礎（ADR 0014）。下列檔案中的設計 token 數值、元件尺寸與 Tailwind 樣式字串取自或改寫自 Circle：

- `apps/web/src/index.css`：shadcn 標準 token 的 oklch 數值、`--radius`、`--container`（來源 `app/globals.css`）
- `apps/web/src/components/app/styles.ts`：按鈕與輸入框的尺寸與樣式（來源 `components/ui/button.tsx`、`components/ui/input.tsx`）
- `apps/web/src/components/app/Shell.tsx`：側邊欄與圓角內容殼的結構與尺寸（來源 `components/layout/main-layout.tsx`、`components/ui/sidebar.tsx`）
- `apps/web/src/pages/project/WorkItems.tsx`、`components/app/icons.tsx`：列表列的版型、狀態與優先級圖示的造型概念（來源 `components/common/issues/issue-line.tsx`、`mock-data/status.tsx`、`mock-data/priorities.tsx`）。圖示為重新繪製，狀態顏色改用 SuperGrid 的 token

來源：https://github.com/ln-dev7/circle（clone 時的 HEAD：`b0ba7ddcc3d0f4c16092236ca6a01b56c0614810`，2026-09-04）

```
MIT License

Copyright (c) 2025 lndev-ui | Circle Template

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

上列授權文字依 Circle 的 `LICENSE.md` 前段摘錄；完整原文以來源 repo 為準。

## Glances

「設定 → 伺服器狀態」的資料來源（ADR 0021）。SuperGrid **沒有複製或修改** Glances 的程式碼：它以官方映像 `nicolargo/glances` 在獨立容器執行，SuperGrid 只透過它的 REST API（HTTP）讀取 JSON。授權為 LGPL-3.0（來源 https://github.com/nicolargo/glances）；因為沒有連結或修改，不影響 SuperGrid 的授權。

## 字型

- Geist Sans、Geist Mono，經由 npm 套件 `@fontsource-variable/geist`、`@fontsource-variable/geist-mono`（5.3.0）自行託管。npm 登錄的授權欄位為 OFL-1.1。

## Tiptap 擴充套件（ADR 0030）

知識庫編輯器（2026/11/15）新增下列 Tiptap 3 套件，授權皆為 MIT（Copyright (c) 2025, Tiptap GmbH），以 npm 相依使用，沒有複製其原始碼：`@tiptap/extension-bubble-menu`（選字浮動工具列）、`@tiptap/extension-highlight`（螢光標示）、`@tiptap/extension-drag-handle`、`@tiptap/extension-drag-handle-react`、`@tiptap/extension-node-range`（區塊拖曳把手）、`@tiptap/extension-code-block`（程式碼區塊，擴充為有語言與複製鈕的節點視圖）。

## 階段 0 規劃的新相依套件（2026/11/15，實作時再對官方 package 確認版本與授權）

依 ADR 0005 登記，**目前尚未安裝**，各階段實作時才加入；授權欄位以 npm 登錄為準，皆為可用於自用專案的寬鬆授權：

| 套件 | 用途 | 預期授權 |
|---|---|---|
| `@tiptap/extension-code-block-lowlight`、`lowlight`（含 `highlight.js` 語言） | 程式碼區塊語法高亮（KB-41） | MIT／BSD-3-Clause |
| `katex` | 公式渲染（KB-41），動態載入 | MIT |
| `mermaid` | 圖表渲染（KB-41），動態載入、`securityLevel: "strict"` | MIT |
| `@tiptap/extension-text-style`、`@tiptap/extension-color` | 文字色（KB-49） | MIT |
| `diff`（或自行實作） | 版本 Diff（KB-45） | BSD-3-Clause |

任務內文的 Markdown 預覽（TSK-5）是自行實作的 `lib/markdown.tsx`（直接輸出 React 元素、不用 innerHTML），**沒有引入 `marked` 或 DOMPurify**，也沒有複製其他專案的程式碼。

編輯器互動（浮動工具列、區塊把手、目錄軌）的設計參考了 Notion、Docmost（AGPL-3.0）與 Novel（Apache-2.0）的操作方式；**沒有複製這兩個專案的程式碼**，全部是依 Tiptap 的公開 API 自行實作。
