# 0017. 摺疊裝置：用網頁標準直接偵測，不引入現成程式庫

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/14 |
| 決策者 | 郭又寧 |
| 相關需求 | docs/design-system/mobile-tablet.md 第 7 節（ADR 0047 整併，原 design.md 6.2）；延伸 ADR 0016 |

## 背景

維護者要求針對摺疊手機優化，並自動偵測螢幕是展開還是收合，且先參考開源專案。

## 評估的開源專案

| 專案 | 授權 | 評估 |
|---|---|---|
| @aaronpowell/react-foldable | MIT | 一組 React 元件與 hook（例如 `useDualScreen`）。README 自稱「proof of concept」，只有 9 顆星、54 個提交，為 Surface Duo 時代的產物，看不出持續維護，也沒有說明使用的是哪一版標準（舊的 spanning 還是現在的 viewport-segments）。**不引入**，只參考它「把偵測包成 hook」的作法。 |
| foldable-devices/demos | BSD-3-Clause | 一組示範（battleship、foldmail、photo-gallery 等），是範例不是程式庫，不能直接依賴。**不引入**，只參考「雙螢幕左側清單、右側內容」的版型。 |
| ngx-foldable | 見其 README | Angular 專用，與本專案的 React 不相容。**不引入**。 |
| MDN、Chrome 文件（Viewport Segments API、Device Posture API） | 文件 | 規格本身就是最可靠的來源，本決策直接使用。 |

結論：沒有適合引入的實作。直接用網頁標準（CSS media feature、`env()`、`visualViewport.segments`、`navigator.devicePosture`），自己寫約 30 行偵測，放在既有的 `lib/device.ts`。

## 決策

- 摺疊手機（Galaxy Z Fold、Pixel Fold）的展開與收合，本質上只是視窗大小改變：用寬度與觸控判斷，不做機型判斷。外螢幕是手機版型，內螢幕是平板版型，切換不需要重新整理。
- 並排雙螢幕（Surface Duo 類）用 `horizontal-viewport-segments: 2` 或 `visualViewport.segments` 偵測，視為平板，左螢幕放側邊欄、右螢幕放內容。
- 半摺姿勢（`device-posture: folded`）先只記錄在 `<html data-posture>`，版型沿用手機或平板，之後有需要再做上下分區。
- 內容區的欄數改用容器查詢，不依賴視窗寬度。

## 後果

### 正面
- 沒有新相依套件，沒有授權問題；不支援這些 API 的瀏覽器行為與一般裝置完全相同。
- 內容區用容器查詢，同時改善了平板與雙螢幕的排版。

### 負面與風險
- Device Posture 與 Viewport Segments 還是實驗性 API，各瀏覽器支援度不一。
- 目前沒有真機驗證，鉸鏈寬度與 `env(viewport-segment-*)` 的實際數值需要拿到裝置後確認。
- 其他頁面仍用視窗斷點（`lg:`），在雙螢幕的半個螢幕裡可能多欄過擠，需逐頁改為容器查詢。

## 考慮過的替代方案

- 用 user agent 或機型清單判斷摺疊裝置：沒採用，機型更新快、清單必定過時，也無法處理使用者拉動視窗大小。
- 引入 react-foldable：沒採用，見上方評估。
