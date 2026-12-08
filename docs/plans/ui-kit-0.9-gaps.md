# UI Kit 0.9.1 升級後的缺口（2026-12-08）

`node docs/design-system/ui-kit/check-project.mjs apps/web/src` 的結果與處置。

## 已套用的規範變更
- 返回按鈕改用 `BackButton`：`pages/kb/VersionDiff.tsx`、`pages/project/ComponentLibrary.tsx`。
- `SettingsCard`／`SettingsRow`：專案內沒有手寫的 `.ui-settings` 列，無需變更。

## 以 `KIT-GAP` 標註的覆寫（`index.css`，刻意保留）
| 編號 | 內容 | 原因 |
|---|---|---|
| SG-OVERLAY | 浮層與底部面板的開合動畫、橫向捲軸（`.ui-popover`、`.ui-sheet`、`.ui-listselect-*`、`.ui-segmented` 等） | 提交 1964d7e 還原的開合手感；Issue #85、#90 的橫向捲軸 |
| SG-DRAWER-ACTIONS | 抽屜內 `Actions pinned="bottom"` 的 sticky 偏移（`.ui-drawer-body .ui-actions--pinned-bottom`） | Issue #91：按鈕沒貼齊抽屜底端 |
| SG-MOTION | `prefers-reduced-motion` 與「減少動態」偏好的 `!important` | 必須贏過 Tailwind 與 kit 的 transition |
| SG-PRINT | 列印樣式（KB-42） | 列印需強制覆寫螢幕樣式 |
| SG-TOUCH | 觸控最小點擊區 | NFR-5／responsive-guard 的 44px 不變條件 |
| SG-FOCUS | 指標輸入時不畫焦點框 | 必須贏過 Tailwind 的 focus-visible ring |

以上需要 kit 提供對應能力後才能移除。

## 未解：全專案沒有 `<AppShell>`
`components/app/Shell.tsx` 是自己的外殼：可釘選側邊欄、專案樹與頁面樹、並排雙螢幕、桌面 PWA 標題列、指令面板、未讀數、頁面進出動畫。`AppShell` 只吃 `nav` 群組與 `tools`，表達不了這些，直接換掉會移除功能並破壞 `responsive-guard`／`overlay-guard`。
已向 kit 提需求：https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit/issues/11（kit 支援後再遷移）。在那之前這一項硬規則會持續失敗，CI 若啟用 `check-project` 需先處理。
