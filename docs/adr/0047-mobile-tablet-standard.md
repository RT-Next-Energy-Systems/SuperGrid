# 0047. 手機與平板規範整併：依一手資料校正，單一文件 mobile-tablet.md

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/26 |
| 決策者 | 郭又寧 |
| 相關決策 | 整併並取代 ADR 0016（裝置模式）、0017（摺疊裝置）、0026（觸控關閉與安全區）、ADR 0044 第 5、6 點（觸控目標與底部面板的理由）、ADR 0046 中「控制項階層」以外的手機規則的**所在位置**；各 ADR 的決定仍有效，規範文字改以 docs/design-system/mobile-tablet.md 為準 |

## 背景

手機與平板的規則散在七處：design.md 6.2（裝置與版型）、6.4（M1–M12）、6.1（頂列控制項尺寸）、DESIGN.md 第 5 節、ux-guidelines 第 3 節、component-sizing.md、ADR 0016／0017／0026／0044／0046。逐次補丁的結果是互相矛盾與過時：

- design.md 5、6.1、7 還寫「按鈕 32／36px」「切換器 48px」「觸控 44px 可見」，與 ADR 0046 之後的階層（M 40、S 32、L 48 可見，點擊區 44）不符。
- CLAUDE.md、DESIGN.md、design.md 15 都寫「M1–M10」，實際已到 M12；ADR 0044 與 Popover 註解宣稱底部面板是為了「拇指範圍內」。
- ADR 0026 的決定 1、2（`useOutsidePress`、原生 `<dialog>` 的 `closeOnBackdrop`）已被 ADR 0045 的 Radix 取代，但沒有標註。
- 設計的依據是「參考 Linear、Jira 的行為」，沒有對照平台的一手規範。

維護者要求：找出適合的手機與平板 UI／UX 規範，針對 SuperGrid 優化，並整理所有 md 使內容一致、沒有過時規範。

## 查證

2026/11/26 讀了下列一手資料（細節與採用方式在 docs/design-system/mobile-tablet.md 第 1 節）：

- Apple HIG：Layout（size class 決定版型、安全區）、Tab bars（導覽不做動作、不隱藏不停用、少量、iPad 可轉側邊欄）、Sheets（一次一層、grabber、向下滑關閉、Done 要配 Cancel／Back、冗長流程不用面板）。
- NN/g〈Bottom Sheets〉：價值在保留脈絡而不是「比較好按」；要有看得見的關閉方式；不堆疊；只用在短互動；支援 Back。
- Android 與 Material 3：視窗尺寸級別（600／840／1200／1600dp）、compact 導覽列 3–5 個、medium rail、expanded 常駐抽屜。
- WCAG 2.2：2.5.8（AA，24px）與 2.5.5（AAA，44px）。
- MDN：viewport 的 `interactive-widget`（鍵盤預設只縮小視覺視窗）。

## 決策

1. **新增 docs/design-system/mobile-tablet.md 作為手機與平板規範的唯一來源**：依據表、裝置模型、導覽、面板、觸控、視窗與鍵盤、摺疊、不變條件（M1–M13）、已知缺口、交付前檢查。design.md 6.2、6.4 刪除，改成指向它；DESIGN.md、ux-guidelines.md、CLAUDE.md 都只留摘要與連結。
2. **校正過時內容**：design.md 的控制項高度、頂列控制項、輸入框、`Select` 尺寸改為與 component-sizing.md 一致；component-sizing.md 補上桌面按鈕的實際尺寸；「M1–M10」全部改為「M1–M13」。
3. **底部面板的理由改寫**：保留背後脈絡、一種元件取代錨定浮層的翻轉與裁切、鍵盤上方定位；不再宣稱「拇指範圍內」（NN/g：中段才是最好按）。
4. **新增 M13 並實作**：手機選單與篩選的底部面板加上 `SheetGrabber`（36×4px、點擊區 44px、向下拖超過 80px 或夠快就關閉、點一下也關閉）；底部面板與確認面板橫放時左右讓出安全區；手機底部分頁列的目前項目圖示加粗（不單靠顏色）。對應 HIG（grabber、swipe to dismiss）與 NN/g（不只靠手勢）。
5. **明列未採用與缺口**（mobile-tablet.md 第 9 節）：Back 關閉面板、橫放手機版型、橫向平板常駐側邊欄、摺疊真機、多段高度面板。原因與重啟條件寫在該節。
6. **標註被取代的決定**：ADR 0016、0017 補一行指向 mobile-tablet.md；ADR 0026 的決定 1、2 標註已被 ADR 0045 取代；ADR 0044 的第 5、6 點標註理由已改寫。

## 後果

### 正面
- 手機與平板規則只有一處可查，改介面前讀 CLAUDE.md → mobile-tablet.md 就夠。
- 底部面板有明確、可及的關閉方式；橫放有瀏海的手機不會被切到。
- 規範有一手來源可以追溯，之後的取捨（為什麼用 rail、為什麼不用 Back 關閉）有依據。

### 負面與風險
- `SheetGrabber` 讓每個手機選單面板頂端多約 20px；選單項目少時看起來略高。
- 把手的拖曳沒有補間（跟手），放開後彈回原位也是即時，符合 motion.md「拖曳不補間」，但手感比原生 iOS 簡單。
- 沒有實機驗證：iPhone Safari 的 `setPointerCapture` 與 `touch-action: none` 行為、橫放瀏海都只能在模擬下檢查。
- 禁止縮放仍與 WCAG 1.4.4 的精神相衝（NFR-5 的既有取捨），本 ADR 只把它明確記錄為「已知的無障礙取捨」。

## 考慮過的替代方案

- **繼續分散在 design.md、DESIGN.md、ux-guidelines**：已經造成矛盾，沒採用。
- **把 mobile-tablet 內容全塞進 design.md 6.2**：design.md 已 670 行，且手機與平板規則跨「版型、元件、動畫」，獨立成檔才好被 CLAUDE.md 與測試引用。
- **立刻做 Back 關閉**：路由會 `replaceState` 改網址、面板項目會導覽，做錯會退掉錯的一步；先寫進缺口，等路由能辨識面板再做。
- **把面板做成多段高度（HIG 的 medium／large detent）**：本專案面板只裝短互動，不需要。
