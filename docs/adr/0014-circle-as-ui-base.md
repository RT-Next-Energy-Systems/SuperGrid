# 0014. 以 Circle 作為介面的視覺與元件基礎

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/13 |
| 決策者 | 郭又寧 |
| 相關需求 | NFR-3 |
| 取代 | ADR 0007 |

## 背景

ADR 0007 以 navy、cream、coral 的自訂視覺為方向，並指定 shadcn/ui 底層使用 Base UI。維護者評估 Circle（https://github.com/ln-dev7/circle，MIT，Linear 風格的 Next.js 範本）後，決定介面以 Circle 為基礎，不再自行維護一套獨立的視覺語言。

評估時查得的事實（評估文件已刪除，以下為保留的結論）：

- 授權：Circle 的 `LICENSE.md` 為 MIT（著作權人 `lndev-ui | Circle Template`）。464 個相依套件中沒有阻礙；唯一的 LGPL 是 Next.js 的 `sharp`，移植到 Vite 後不會用到。
- Circle 無法靜態輸出：加上 `output: 'export'` 後 `next build` 失敗，訊息為 `Page "/[orgId]/agent" is missing "generateStaticParams()"`。SuperGrid 前端是 Vite 靜態檔（ADR 0001、0010），不能直接使用 Circle 的專案。
- Circle 只用到 `next/link`、`next/navigation`、`next/font/google`，沒有伺服器端依賴，元件可移植為純 React。
- Circle 的 `components/ui/*` 不依賴 Zustand 與 mock-data；`components/common/*` 與 `components/layout/*` 則綁定 Zustand、nuqs 與 `mock-data/`。
- Circle 免費版使用 Radix（18 個 `@radix-ui/react-*`），Base UI 版是作者的付費產品。
- 專案內嵌的 `components/data-table-filter/`（bazza/ui）沒有附授權檔，授權未確認。品牌圖示來自 logos.lndev.me，商標歸各品牌。
- 程式碼：TypeScript strict、build 與 lint 通過、沒有測試。

## 決策

1. **設計新介面時先採用 Circle。** 做任何畫面或元件前，先查 Circle 有沒有對應的版型或元件；有就依它的結構、尺寸與樣式實作，沒有才依 `docs/design-system/design.md` 自行設計，並把新增的規則回寫 design.md。
2. **視覺 token 以 Circle 為準。** `docs/design-system/design.md` 的色彩、字級、圓角、列高、控制項高度、側邊欄寬度改為 Circle 的數值；原本的 navy、cream、coral 色盤停用。Circle 沒有的部分（狀態燈、Git 分支顏色、中文字型、知識庫編輯器）由 SuperGrid 補充，仍以 design.md 為準。
3. **允許複製 Circle 的程式碼**（依 ADR 0005）。複製時：
   - 保留 MIT 授權聲明，記錄在專案根目錄的 `THIRD_PARTY_NOTICES.md`（第一次複製時建立），並在變更說明中註明來源檔案路徑與 commit。
   - 移除 Next.js、Zustand、nuqs、`mock-data` 的耦合，改成 props 與 SuperGrid 的資料層。
   - 不複製 `components/data-table-filter/`（授權未確認）、品牌圖示、側邊欄的推廣文字。
4. **前端框架不變**：Vite、React、Tailwind CSS、靜態輸出，不採用 Next.js。
5. **shadcn/ui 底層改用 Radix**，與 Circle 一致，這樣 Circle 的 `asChild` 寫法可以直接沿用。新增 shadcn 元件時用 `-b radix`。shadcn 官方文件目前說 Base UI 是預設、Radix 仍持續支援且可逐元件遷移；若日後要換，另開 ADR。
6. 平台限制：Circle 是展示範本，沒有測試。移植的元件要附 SuperGrid 自己的測試（依 CLAUDE.md 工作規則 6）。

## 後果

### 正面
- 不必從零設計視覺；Circle 已涵蓋列表、側邊欄、狀態圖示、優先級圖示、指令面板與設定頁等版型。
- 元件原始碼可直接參考或複製，shadcn 底層與 Circle 一致。

### 負面與風險
- 專案原本的品牌識別（navy、cream、coral、IBM Plex）放棄。
- **現有介面尚未遷移**：`apps/web/src/index.css`、`components/app/Shell.tsx`、`pages/LoginPage.tsx`、`pages/kb/Editor.tsx`、`pages/project/GitGraph.tsx` 仍使用舊 token（`--bg-page`、`--bg-surface`、IBM Plex）。design.md 改版後與這些檔案不一致，遷移需另行安排。
- Circle 單一作者維護，維護頻率未確認；更新不會自動同步，我們複製的是某一時間點的快照。
- Circle 的狀態顏色寫死在圖示 SVG 內（例如 `mock-data/status.tsx` 的 `#facc15`），與 design.md「元件內不得寫死色碼」衝突；複製時必須改為 token。
- Circle 的一些樣式與 design.md 原有規則不同（標籤為膠囊形、列高 44px、字重用到 600、預設深色）；以 Circle 為準，design.md 已同步調整。
- Geist 字型授權預期為 OFL，未確認；Geist 沒有中文字形，中文仍走系統字型。
- 暫存的評估資料（clone 的 Circle、截圖）不保留，要重新比對時需再 clone。`docs/design-reference/` 目錄不存在，視覺並排比較從未執行。

## 考慮過的替代方案

- 維持 ADR 0007 的自訂視覺：沒採用，維護者決定以 Circle 為基礎。
- 直接以 Circle 專案為底（fork）：沒採用，無法靜態輸出，且違反 CLAUDE.md 工作規則 2（不 fork 現成系統）。
- 底層改用 Base UI：沒採用，Circle 免費版是 Radix，沿用可省去改寫；之後可用 shadcn 的遷移 skill 逐元件轉換。
