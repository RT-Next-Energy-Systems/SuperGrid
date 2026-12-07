# 待 RTnexen UI Kit 補的需求（依 kit 的 AGENTS.md）

SuperGrid 已同步 kit v0.6.0。下列項目 kit 沒有涵蓋或不符，SuperGrid 暫時維持現有實作（沒有為它們另寫自訂樣式），kit 發版後再替換。

| # | 情況 | 查證結果 | 目前處理 |
|---|---|---|---|
| 1 | **行內改名要能用在樹狀列**：由外部決定何時進入編輯（掛載即編輯）、選字（IME）確認的 Enter 不可送出、`onDone` 結束時卸載。 | kit 的 `InlineRename` 是「顯示文字的按鈕，點擊才變輸入框」，Enter 沒排除 `isComposing`／`keyCode 229`，中文選字時會誤儲存；沒有「掛載即編輯」的用法。 | 保留 `components/app/InlineRename.tsx`（頁面樹、面板名稱欄位使用）。 |
| 2 | **DatePicker 要能清除、必填、帶 `name`／`id` 讓 `<Field htmlFor>` 與表單驗證運作，顯示格式跟著語系**。 | kit 的 `DatePicker` 只能選日期，無法清空（專案的開始日、截止日、任務到期日、資料庫日期欄位都可為空），沒有 `required`，顯示的是 ISO 字串。 | 日期欄位維持 `<Input type="date">`。 |
| 3 | **選項有「已選」勾選的圖示選單**（列表的快速改狀態、優先級）。 | `MenuButton` 沒有單選已選狀態與圖示觸發的版本，`PickerMenu` 需要。 | 保留 `components/app/PickerMenu.tsx`。 |

此次已改用 kit 0.6.0 的部分：`UIProvider`（圖示換成 SuperGrid 的語意圖示）、`<html data-ui-device／data-ui-touch／data-ui-tablet-layout>`（由 `lib/device.ts` 寫入，kit 元件跟著使用者選的顯示模式走）、`ScrollStrip`／`useScrollStrip`（取代自製的 `lib/scrollStrip.ts` 與 index.css 遮罩）、`StatusDot`、`Select` 不再自己判斷手機。
