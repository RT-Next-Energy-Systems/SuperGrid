# 向 RTnexen UI Kit 提出的需求紀錄（依 kit 的 AGENTS.md）

| 需求 | 結果 |
|---|---|
| 行內改名要能掛載即編輯、中文選字不誤送出 | kit v0.6.1 的 `InlineRename` 已支援（`editing`／`defaultEditing`、`maxLength`、IME 防護）。SuperGrid 已改用，自製版已移除。 |
| DatePicker 要能清除、必填、繁中格式 | kit v0.6.1 的 `DatePicker` 已支援（`clearable`、`required`、`name`、`id`）。SuperGrid 的 8 處日期欄位已改用。 |
| 單選圖示選單 | kit v0.6.1 新增 `PickerMenu`。SuperGrid 已改用，自製版已移除。 |

## 仍待處理
- 資料庫日期儲存格的編輯浮層（`pages/kb/database/cells.tsx` 的 `DateEditor`）需要「含時間（datetime-local）」與起訖日，kit 的 `DatePicker` 只選日期，所以仍用原生輸入框。若要改用 kit，需另提需求（日期加時間）。
