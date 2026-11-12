# Grid 的 KiCad 顯示功能整理

| 項目 | 內容 |
|---|---|
| 來源 | https://github.com/RT-Next-Energy-Systems/grid（`main`，2026/11/12 讀取） |
| 對應需求 | CKT-1、CKT-3；需求文件待決事項 4 |

路徑皆為 Grid repo 內的相對路徑。只寫程式碼中實際看到的內容，推論會標明。

## 摘要

Grid 有兩種 KiCad 顯示，做法不同：

| 功能 | 位置 | 渲染方式 |
|---|---|---|
| 專案的原理圖與佈線圖 | 專案詳情的「電路板」分頁 | 瀏覽器端即時渲染，使用 KiCanvas |
| 元件的符號與封裝預覽 | 元件詳情頁 | 後端解析檔案，前端用自製 SVG 繪製 |

兩者都沒有預先產圖，也沒有顯示 DRC 或 ERC 結果（在 KiCad 相關檔案中找不到）。

## 1. 專案原理圖與佈線圖

### 資料來源

- 專案設定中的 `projects.github_repo`（格式 `owner/repo`）。
- 後端以環境變數 `GITHUB_TOKEN` 呼叫 GitHub REST API（`lib/github.ts` 的 `listTree()`、`getFile()`）。瀏覽器不直連 GitHub。
- 固定讀取 `main` 分支（`lib/project-kicad.ts` 的 `listKicadCandidates()`、`resolveKicadFiles()`）。

### 流程

1. 前端呼叫 `GET /api/projects/kicad?projectId=`（`app/api/projects/kicad/route.ts`），只要求已登入。
2. 後端列出 repo 的完整檔案樹，找出所有 `.kicad_sch` 與 `.kicad_pcb`。
3. 後端逐一取得檔案內容，以 JSON 回傳 `{ sources, truncated }`，每個來源含 `type`、`name`、`content`。
4. 前端一次取得後，原理圖與佈線圖兩個檢視各取自己的部分，切換時不再請求（`components/project-pcb-panel.tsx`、`components/project-kicad-panel.tsx`）。

### 渲染

- 元件：KiCanvas 的 `<kicanvas-embed>` 與 `<kicanvas-source>`（`components/kicanvas-preview.tsx` 的 `KicanvasPreview`）。
- 載入方式：執行時從 `https://kicanvas.org/kicanvas/kicanvas.js` 載入 script，註解說明 KiCanvas 沒有 npm 套件。
- 檔案內容寫入 `textContent`，不經過 HTML 解析。
- 多個來源時使用 `controls="full"`，由 KiCanvas 自己的專案面板切換圖紙；單一來源用 `controls="basic"`。
- 以「類型、檔名、內容長度」作為指紋，避免重複建立元件。

### 不快取

`lib/project-kicad.ts` 的註解說明刻意不存入 D1：這是偶爾開啟的檢視分頁，即時讀取約數秒可接受，且 Cloudflare 排程的子請求額度已經吃緊。

### 專案開關

`projects.show_kicad`（`migrations/0077_project_show_kicad.sql`）可在專案設定關閉此檢視，預設開啟。

## 2. 元件符號與封裝預覽

- API：`GET /api/kicad-preview?symbol=` 或 `?footprint=`（`app/api/kicad-preview/route.ts`），只要求已登入。
- 資料來源有兩個，互不混用：
  - 公司元件庫：GitHub 私有 repo 的 `RTnexen.kicad_sym` 與 `Footprint.pretty/*.kicad_mod`（`lib/github.ts`）。
  - KiCad 官方元件庫：GitLab 公開專案，不需 token（`lib/kicad-gitlab.ts`）。
- 後端用自製的 S-expression 解析器取出圖形（`lib/kicad-sexpr.ts`、`lib/kicad.ts` 的 `extractSymbolGraphics()`、`lib/kicad-footprint.ts` 的 `extractFootprintGraphics()`）。
- 前端用 SVG 繪製（`lib/kicad-svg.tsx`、`components/kicad-symbol-preview.tsx`、`components/kicad-footprint-preview.tsx`）。
- 支援的圖形：折線、圓、弧、矩形（`lib/kicad.ts` 的 `KicadShape`）。

這部分屬於元件庫功能，不在 SuperGrid 第一階段的需求內。

## 3. 限制

| # | 限制 | 來源 |
|---|---|---|
| 1 | 只顯示 `main` 分支的最新版本，不能切換提交 | `lib/project-kicad.ts` |
| 2 | 原理圖最多 12 張，全部檔案合計上限 4 MB，超過時截斷並顯示提示 | `lib/project-kicad.ts` `MAX_SHEETS`、`MAX_TOTAL_BYTES` |
| 3 | 多個 `.kicad_pcb` 時只顯示找到的第一個 | `lib/project-kicad.ts` `resolveKicadFiles()` |
| 4 | 每次開啟都即時向 GitHub 讀取，沒有快取 | `lib/project-kicad.ts` 註解 |
| 5 | 中文等非拉丁文字顯示為「?」，是 KiCanvas 的限制；Grid 偵測後顯示警示 | `lib/kicanvas-text.ts` `hasUnsupportedKicanvasText()` |
| 6 | `theme` 屬性無效；Grid 在載入 script 前把主題寫入 localStorage 的 `kc:prefs:theme` | `components/kicanvas-preview.tsx` |
| 7 | KiCanvas 從 kicanvas.org 即時載入，沒有鎖定版本 | `components/kicanvas-preview.tsx` `SCRIPT_SRC` |
| 8 | 以單一 `GITHUB_TOKEN` 存取所有 repo，不是 GitHub App | `lib/github.ts` |
| 9 | 讀取 KiCad 檔案的 API 只檢查是否登入 | `app/api/projects/kicad/route.ts` |

第 5、6 項是 Grid 對所載入版本的觀察；目前 KiCanvas 是否仍如此：未確認。

## 4. 與 SuperGrid 的差異

| 項目 | Grid | SuperGrid 需求或決策 |
|---|---|---|
| 版本 | 只有 `main` 最新 | 可切換到任一提交（CKT-2） |
| 快取 | 無 | 以（repo、SHA、路徑）快取，有容量上限（ADR 0006） |
| 多個 repo | 一個專案一個電路 repo | 同類別可有多個 repo（PRJ-7） |
| GitHub 存取 | 個人 token | GitHub App（ADR 0002） |
| 權限 | 登入即可讀 | 後端依專案權限檢查（ADR 0008、AUTH-5） |
| 原理圖與 PCB 切換 | 分頁內兩個檢視，共用一次讀取 | 預覽框工具列切換（design.md） |

## 5. 重現功能時要保留的行為

依 CKT-3，以下行為需要在 SuperGrid 重新實作，不複製原始碼：

1. 自動找出 repo 內所有原理圖與 PCB 檔案，不需要手動指定路徑。
2. 階層式原理圖的多張圖紙可切換。
3. 原理圖與 PCB 一次取得，切換時不重新讀取。
4. 檔案過多或過大時截斷並告知。
5. 含中文文字時告知會顯示為「?」。
6. 使用 KiCad 桌面版的配色。
7. repo 沒有 KiCad 檔案、未設定 repo、讀取失敗，各有對應的訊息。

## 6. 實作前需查證

- KiCanvas 的授權、是否已有可鎖定版本的發佈方式、是否可自行託管。
- KiCanvas 目前對 `theme` 屬性與非拉丁文字的支援狀況。
- KiCanvas 對團隊使用的 KiCad 版本的檔案格式支援。
