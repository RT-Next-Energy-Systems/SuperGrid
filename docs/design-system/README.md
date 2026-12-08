# RTnexen UI Kit

元件本身零執行期相依、可直接逐位元組複製到任何 React（>= 18）專案使用的團隊通用 UI 元件庫與設計規範。

## 新專案

```bash
node tools/create-app.mjs ../my-app   # 發佈後：npx create-rtnexen-app my-app
cd ../my-app && npm i && npm run dev
```

產出已含 `AppShell` 三種版面、返回、工具箱與 CI 檢查；只需加入導覽、工具與頁面內容。

## 目錄結構

| 路徑 | 內容 |
|---|---|
| [`ui-kit/README.md`](ui-kit/README.md) | 元件庫總覽、安裝方式、Token 系統、元件與鍵盤對照表、無障礙與整合指南 |
| [`ui-kit/patterns.md`](ui-kit/patterns.md) | 版面骨架、頂列順序、按鈕排列、表單驗證、空狀態與無障礙規範 |
| [`ui-kit/ui.css`](ui-kit/ui.css) | 淺色／深色／觸控 Token 與全套元件樣式（只依賴這一個 CSS 檔） |
| [`ui-kit/UI.tsx`](ui-kit/UI.tsx) | React 元件實作（只依賴 `react` 與 `ui.css`） |
| [`ui-kit/preview.html`](ui-kit/preview.html) | 免建置，直接用瀏覽器打開即可檢視淺色／深色／觸控模式預覽 |
| [`ui-kit/VERSION`](ui-kit/VERSION) | 目前語意化版本號 |
| [`CHANGELOG.md`](CHANGELOG.md) | 版本變更紀錄與破壞性／外觀異動說明 |
| [`LICENSE`](LICENSE) | MIT 授權條款 |

> 對外發布與下游複製的範圍僅限 `README.md` 與 `ui-kit/`；根目錄的 `package.json`、`tsconfig.json`、`tools/`、`.github/` 為本 repo 開發與 CI 檢查專用，下游不需複製。

## 快速開始

1. 複製 `ui-kit/ui.css` 與 `ui-kit/UI.tsx` 到你的專案中。
   - **元件本身零相依**：只依賴 `react`（>= 18）與同資料夾的 `ui.css`。
   - **圖示庫為選用建議**：團隊建議搭配 `@solar-icons/react`（Linear 風格）：
     ```bash
     npm i @solar-icons/react
     ```
     若不安裝圖示庫，元件仍可正常編譯與運作：`SearchInput` 清除鈕、`Dialog`／`Drawer` 關閉鈕與 `PageBar` 返回鈕皆內建純 SVG 備援；其餘 `icon` 插槽皆為選填（或可傳入任意自訂 SVG）。
2. 在入口處**不分層**引入樣式：
   ```tsx
   import "./ui.css";
   import { PageBar, SearchInput, Button, Segmented } from "./UI";
   ```
3. 開發新頁面或元件時，請優先遵守 [`ui-kit/patterns.md`](ui-kit/patterns.md) 的版面與互動規範：
   - **單一頂列（`PageBar`）**：固定順序為「標題／麵包屑 → 搜尋 → 篩選／檢視切換 → 次要動作 → 最右側唯一 Primary 動作」。
   - **不重複造輪子**：表單欄位用 `Field`，空清單區分 `empty` 與 `no-results`，不可復原操作用 `ConfirmDialog`。
   - **不寫死樣式**：只調整 `--ui-*` CSS 變數，不在個別元件覆寫色碼或圓角。

## 開發與 CI 檢查

```bash
npm ci
npx tsc --noEmit
node tools/check-contrast.mjs
```

所有文字檔皆透過 `.gitattributes` 鎖定 LF 換行，確保跨平台複製後的 SHA-256 雜湊一致。授權採用 [MIT License](LICENSE)。
