# 第三方聲明

依 ADR 0005 登記 SuperGrid 使用或參考的所有外部 repo。新增來源時同時更新下方總覽與對應段落。

## 總覽

### 複製或改寫了原始碼（須保留授權聲明）

| 來源 | 授權 | 在 SuperGrid 的位置 | 段落 |
|---|---|---|---|
| [ln-dev7/circle](https://github.com/ln-dev7/circle) | MIT | `index.css` token、`Shell.tsx`、`WorkItems.tsx`、`icons.tsx` | Circle |
| [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | MIT | `apps/web/src/components/ui/*` | shadcn/ui |
| [lramos33/big-calendar](https://github.com/lramos33/big-calendar) | MIT | `apps/web/src/pages/calendar/model.ts`、`Views.tsx` | big-calendar |
| [tscircuit/kicadts](https://github.com/tscircuit/kicadts) | MIT | `apps/api/vendor/kicadts`（未修改的 `dist`） | KiCad 元件庫 |
| [RT-Next-Energy-Systems/RTnexen_UI_Kit](https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit)（內部，private） | MIT | `docs/design-system/`（逐位元組複本） | RTnexen UI Kit |

### 執行時使用、沒有修改

| 來源 | 授權 | 用法 | 段落 |
|---|---|---|---|
| [theacodes/kicanvas](https://github.com/theacodes/kicanvas) | MIT | 瀏覽器從 `kicanvas.org` 載入 script | KiCanvas |
| [nicolargo/glances](https://github.com/nicolargo/glances) | LGPL-3.0 | 獨立容器，只讀 REST API | Glances |
| [saoudi-h/solar-icons](https://github.com/saoudi-h/solar-icons)（圖示由 480 Design 設計） | MIT（程式）、CC BY 4.0（圖示） | npm 相依 `@solar-icons/react` | Solar Icons |
| [kovacsv/occt-import-js](https://github.com/kovacsv/occt-import-js) | LGPL-2.1 | npm 相依，動態載入 wasm | KiCad 元件庫的 3D 預覽 |
| 其他 npm 相依 | 見各段 | `apps/*/package.json` | npm 相依 |
| 容器映像（postgres、cloudflared、node） | 見段落 | `compose.*.yml`、`Dockerfile` | 執行環境的容器映像 |

### 只參考設計或架構，沒有複製程式碼

見「只參考、未複製的專案」段落：Docmost、Novel、Plane、Twenty、Huly、Kaneo、shadcn-admin、kiutils，以及內部前身 Grid、GridOne。

## Circle

SuperGrid 的介面以 Circle 為視覺與元件基礎（ADR 0014）。下列檔案中的設計 token 數值、元件尺寸與 Tailwind 樣式字串取自或改寫自 Circle：

- `apps/web/src/index.css`：shadcn 標準 token 的 oklch 數值、`--radius`、`--container`（來源 `app/globals.css`）
- `apps/web/src/components/app/Shell.tsx`：側邊欄與圓角內容殼的結構與尺寸（來源 `components/layout/main-layout.tsx`、`components/ui/sidebar.tsx`）
- `apps/web/src/pages/project/WorkItems.tsx`、`components/app/icons.tsx`：列表列的版型、狀態與優先級圖示的造型概念（來源 `components/common/issues/issue-line.tsx`、`mock-data/status.tsx`、`mock-data/priorities.tsx`）。圖示為重新繪製，狀態顏色改用 SuperGrid 的 token

`apps/web/src/components/app/styles.ts` 原本也改寫自 Circle 的按鈕與輸入框樣式，ADR 0055 之後改為對應 RTnexen UI Kit 的類別，已不含 Circle 的程式碼。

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
- Anton，經由 npm 套件 `@fontsource/anton`（5.3.0）自行託管，只用於品牌字樣「SuperGrid」。授權為 OFL-1.1。

來源：https://github.com/fontsource/font-files

## Tiptap 擴充套件（ADR 0030）

知識庫編輯器（2026/11/15）新增下列 Tiptap 3 套件，授權皆為 MIT（Copyright (c) 2025, Tiptap GmbH），以 npm 相依使用，沒有複製其原始碼：`@tiptap/extension-bubble-menu`（選字浮動工具列）、`@tiptap/extension-highlight`（螢光標示）、`@tiptap/extension-drag-handle`、`@tiptap/extension-drag-handle-react`、`@tiptap/extension-node-range`（區塊拖曳把手）、`@tiptap/extension-code-block`（程式碼區塊，擴充為有語言與複製鈕的節點視圖）。

## 階段 0 規劃的新相依套件（2026/11/15 規劃，2026/12/15 依 `node_modules` 核對）

依 ADR 0005 登記；授權欄位以已安裝套件的 `package.json` 為準：

| 套件 | 用途 | 授權 | 狀態 |
|---|---|---|---|
| `@tiptap/extension-code-block-lowlight`、`lowlight` 3.3.0（含 `highlight.js` 11.12.0 語言） | 程式碼區塊語法高亮（KB-41） | MIT／MIT／BSD-3-Clause | 已安裝 |
| `katex` 0.19.1 | 公式渲染（KB-41），動態載入 | MIT | 已安裝 |
| `mermaid` 12.3.0 | 圖表渲染（KB-41），動態載入、`securityLevel: "strict"` | MIT | 已安裝 |
| `@tiptap/extension-text-style`、`@tiptap/extension-color` | 文字色（KB-49） | MIT | 未安裝 |
| `diff` | 版本 Diff（KB-45） | BSD-3-Clause | 未安裝 |

任務內文的 Markdown 預覽（TSK-5）是自行實作的 `lib/markdown.tsx`（直接輸出 React 元素、不用 innerHTML），**沒有引入 `marked` 或 DOMPurify**，也沒有複製其他專案的程式碼。

編輯器互動（浮動工具列、區塊把手、目錄軌）的設計參考了 Notion、Docmost（AGPL-3.0）與 Novel（Apache-2.0）的操作方式；**沒有複製這兩個專案的程式碼**，全部是依 Tiptap 的公開 API 自行實作。

## KiCad 元件庫的 3D 預覽（ADR 0037，2026/11/17）

新增兩個 npm 相依，皆只在開啟 3D 分頁時動態載入，沒有複製其原始碼：

| 套件 | 版本 | 授權 | 用途 |
|---|---|---|---|
| `three` | 0.187.0 | MIT | 3D 顯示、`OrbitControls`、`VRMLLoader`（顯示 `.wrl`） |
| `occt-import-js` | 0.0.23 | LGPL-2.1（內含 Open CASCADE Technology，LGPL-2.1 加例外；授權文字在套件的 `license.occt-import-js.txt`、`license.occt.txt`） | 在瀏覽器端把 `.step`／`.stp` 轉成網格（WebAssembly）。以獨立的 wasm 檔案動態載入，沒有修改其程式碼；SuperGrid 自用、不散布修改版 |

型別（開發用）：`@types/three`（MIT）。KiCanvas 沿用 ADR 0006 的載入方式，未新增。

元件庫解析（ADR 0039，取代 ADR 0038 的 kiutils）：`kicadts` 0.0.65（https://github.com/tscircuit/kicadts，MIT，Copyright (c) 2025 tscircuit Inc.）。未修改的 `dist` 與授權文字隨 repo 附帶於 `apps/api/vendor/kicadts`（上游 `package.json` 的 `typescript@^5` peer 相依與本專案衝突，故移除該欄位）。符號與封裝的 SVG 繪製（`apps/api/src/kicad/render.ts`）自行實作，沒有複製 KiCad 或 KiCanvas 的程式碼。

匯入 Markdown（ADR 0036）的解析器是自行實作的 `apps/api/src/kb/markdown.ts`，沒有引入 markdown-it／remark，也沒有複製其他專案的程式碼。

## shadcn/ui（ADR 0045，2026/11/26）

全站的基礎元件改用 shadcn/ui。shadcn/ui 不是套件，是把元件原始碼複製進專案（`apps/web/src/components/ui/`，由 `npx shadcn@latest add` 產生，style new-york、baseColor zinc），再依本專案規範修改：動畫改為 `data-motion`、圖示改走 `glyphs.ts`、顏色與尺寸改為 token、移除 `animate-pulse`。

ADR 0055 之後基礎元件改由 RTnexen UI Kit 提供，`components/ui/` 只剩 `button`、`checkbox`、`input`、`textarea` 四個轉接檔。它們保留 shadcn 的 API（variant／size 名稱、`asChild`、`cn()`），樣式改用 kit 的類別。`cmdk`、`sonner` 已移除。

| 來源 | 授權 | 用途 |
|---|---|---|
| shadcn/ui（https://github.com/shadcn-ui/ui，Copyright (c) 2023 shadcn） | MIT | `components/ui/*` 轉接檔的 API 與結構 |
| `radix-ui` 1.8.1（Radix Primitives，https://github.com/radix-ui/primitives） | MIT | 只剩 `button.tsx` 的 `Slot`（`asChild`） |
| `class-variance-authority`、`clsx`、`tailwind-merge` | Apache-2.0、MIT、MIT | `buttonVariants` 與 `cn()` |

參考但未複製程式碼：shadcn-admin（https://github.com/satnaing/shadcn-admin，MIT）的後台骨架與錯誤頁、確認對話框的 `isLoading`。

## big-calendar（ADR 0048，2026/12/15 補登）

日曆頁的月格與時間軸排版演算法改寫自 big-calendar：`apps/web/src/pages/calendar/model.ts` 改寫自上游 `src/calendar/helpers.ts` 的 `getCalendarCells`、`calculateMonthEventPositions`、`groupEvents`、`getEventBlockStyle`；`Views.tsx` 的月、週、日、議程版型參考上游的 `month-view`、`week-and-day-view`、`agenda-view`。改寫內容與出處記在 `model.ts` 開頭。新增相依 `date-fns` 4.1.0（MIT，https://github.com/date-fns/date-fns）。

來源：https://github.com/lramos33/big-calendar

```
MIT License

Copyright (c) 2025 Leonardo Ramos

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

## RTnexen UI Kit（ADR 0055）

`docs/design-system/` 是 RTnexen UI Kit 的逐位元組複本（`scripts/ui-kit-sync.mjs` 同步，版本記在 `scripts/ui-kit.lock.json`），前端以別名 `@kit` 直接引用其中的 `ui-kit/ui.css` 與元件。授權為 MIT（Copyright (c) 2026 RT Next Energy Systems），全文在 `docs/design-system/LICENSE`。

來源：https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit（內部 repo，目前為 private）。SuperGrid 若公開，這份複本會一併公開，須先取得 UI team 同意。

## KiCanvas（ADR 0006）

電路分頁的 KiCad 預覽使用 KiCanvas。KiCanvas 沒有 npm 套件，瀏覽器在使用時從 `https://kicanvas.org/kicanvas/kicanvas.js` 載入（可用 `VITE_KICANVAS_SRC` 改為自行託管），SuperGrid 沒有複製或修改它的程式碼。授權為 MIT，KiCanvas is (c) 2022 by Alethea Katherine Flowers。改為自行託管時，須把上游的 `LICENSE.md` 一起放上。

來源：https://github.com/theacodes/kicanvas

## Solar Icons（ADR 0052）

全站圖示來自 npm 套件 `@solar-icons/react` 2.8.0，經 `apps/web/src/components/app/glyphs.ts` 取用，沒有修改圖示。

- 套件程式：MIT，Copyright (c) 2024 Hakim Saoudi（https://github.com/saoudi-h/solar-icons）
- 圖示設計：Solar Icons Set by 480 Design（https://www.figma.com/community/file/1166831539721848736），授權為 CC BY 4.0（https://creativecommons.org/licenses/by/4.0/）。依 CC BY 4.0 標示作者：**Icons: Solar Icons Set by 480 Design, licensed under CC BY 4.0.**

## npm 相依（2026/12/15 依 `node_modules` 核對）

以下為直接相依，皆以未修改的套件使用；授權以已安裝套件的 `package.json` 為準。上方各段已列的套件不再重複。

| 套件 | 授權 | 來源 |
|---|---|---|
| `react`、`react-dom` | MIT | https://github.com/react/react |
| `hono`、`@hono/node-server` | MIT | https://github.com/honojs/hono |
| `better-auth`、`@better-auth/drizzle-adapter` | MIT | https://github.com/better-auth/better-auth |
| `drizzle-orm`、`drizzle-kit` | Apache-2.0、MIT | https://github.com/drizzle-team/drizzle-orm |
| `pg` | MIT | https://github.com/brianc/node-postgres |
| `zod` | MIT | https://github.com/colinhacks/zod |
| `ws` | MIT | https://github.com/websockets/ws |
| `yjs`、`y-indexeddb` | MIT | https://github.com/yjs/yjs |
| `@hocuspocus/server`、`@hocuspocus/provider` | MIT | https://github.com/ueberdosis/hocuspocus |
| `@tiptap/*`（上方未列者：core、react、pm、starter-kit、suggestion、blockquote、collaboration、collaboration-caret、details、image、list、placeholder、table） | MIT | https://github.com/ueberdosis/tiptap |
| `tailwindcss`、`@tailwindcss/vite` | MIT | https://github.com/tailwindlabs/tailwindcss |
| `tw-animate-css` | MIT | https://github.com/Wombosvideo/tw-animate-css |
| 開發工具：`vite`、`@vitejs/plugin-react`、`vitest`、`tsx`、`typescript`、`@types/*` | MIT（`typescript` 為 Apache-2.0） | 各套件的 npm 頁面 |

## 執行環境的容器映像

下列映像以獨立容器執行，SuperGrid 沒有修改，也不隨 SuperGrid 映像散布：

| 映像 | 授權 | 用途 |
|---|---|---|
| `postgres:17-alpine` | PostgreSQL License | 資料庫與備份 |
| `cloudflare/cloudflared` | Apache-2.0 | Cloudflare Tunnel（正式環境） |
| `nicolargo/glances` | LGPL-3.0 | 伺服器狀態（見 Glances 段） |
| `node:24-alpine` | MIT（Node.js） | SuperGrid 映像的基底（`Dockerfile`） |

## 只參考、未複製的專案

依工作規則 2（不 fork），下列專案只參考設計、互動或架構，SuperGrid 沒有複製其程式碼：

| 專案 | 授權 | 參考內容 | 紀錄 |
|---|---|---|---|
| [docmost/docmost](https://github.com/docmost/docmost) | AGPL-3.0（`ee/` 為專有授權，不得使用） | 知識庫編輯器的互動、資料庫評估 | ADR 0015、0030 |
| [steven-tey/novel](https://github.com/steven-tey/novel) | Apache-2.0 | 編輯器互動 | ADR 0030 |
| [makeplane/plane](https://github.com/makeplane/plane) | AGPL-3.0 | 裝置版面、總覽、容器查詢 | ADR 0016、0049、0050 |
| [twentyhq/twenty](https://github.com/twentyhq/twenty) | AGPL-3.0 | 三種顯示模式的架構 | ADR 0050 |
| [hcengineering/platform](https://github.com/hcengineering/platform)（Huly） | EPL-2.0 | 評估後不整合 | ADR 0016 |
| [usekaneo/kaneo](https://github.com/usekaneo/kaneo) | MIT | 後端底座評估，未採用 | ADR 0009 |
| [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) | MIT | 後台骨架、錯誤頁 | ADR 0045 |
| [mvnmgrx/kiutils](https://github.com/mvnmgrx/kiutils) | GPL-3.0 | 曾以子程序呼叫，已由 kicadts 取代 | ADR 0038、0039 |

### 內部前身（非第三方）

- Grid（https://github.com/RT-Next-Energy-Systems/grid，private）：只作參考（CLAUDE.md）。`docs/references/grid-*.md` 是從 Grid 整理的資料；SuperGrid 若公開，這些內容會一併公開，須先取得維護者同意。
- GridOne：fork 自 Plane 的前身系統，SuperGrid 沒有沿用其程式碼（ADR 0009）。
