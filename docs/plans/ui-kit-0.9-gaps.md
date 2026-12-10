# UI Kit 0.9.1 升級後的缺口（2026-12-08）

`node docs/design-system/ui-kit/check-project.mjs apps/web/src` 的結果與處置。

## 已套用的規範變更
- 返回按鈕改用 `BackButton`：`pages/kb/VersionDiff.tsx`、`pages/project/ComponentLibrary.tsx`。
- `SettingsCard`／`SettingsRow`：專案內沒有手寫的 `.ui-settings` 列，無需變更。

## 以 `KIT-GAP` 標註的覆寫（`index.css`，刻意保留）
| 編號 | 內容 | 原因 |
|---|---|---|
| SG-OVERLAY | 浮層與底部面板的開合動畫、橫向捲軸（`.ui-popover`、`.ui-sheet`、`.ui-listselect-*`、`.ui-segmented` 等） | 提交 1964d7e 還原的開合手感；Issue #85、#90 的橫向捲軸 |
| SG-MOTION | `prefers-reduced-motion` 與「減少動態」偏好的 `!important` | 必須贏過 Tailwind 與 kit 的 transition |
| SG-PRINT | 列印樣式（KB-42） | 列印需強制覆寫螢幕樣式 |
| SG-TOUCH | 觸控最小點擊區 | NFR-5／responsive-guard 的 44px 不變條件 |
| SG-FOCUS | 指標輸入時不畫焦點框 | 必須贏過 Tailwind 的 focus-visible ring |

以上需要 kit 提供對應能力後才能移除。

## AppShell
已於 kit 0.13.0 遷移（`components/app/Shell.tsx`），本節舊的缺口作廢。

## 2026-12-09（kit 1.0.1）新增標註
`check-project` 警告 0 項。進度條已全改用 kit `ProgressBar`；其餘以 `KIT-GAP` 標註，等 kit 提供能力：
| 編號 | 內容 | 需求（給 UI Team） |
|---|---|---|
| SG-DYNAMIC | 資料算出的幾何值：甘特／時間軸位置與寬度、日曆時間格高度與欄模板、表格欄模板與樹狀縮排、圖表色、側邊樹縮排、Git 圖列高 | kit 提供可吃動態數值的 API（例如 DataTable 欄寬、Timeline／Calendar 格線、Tree 縮排），或明定「動態數值用 CSS 變數」的核可寫法 |
| SG-LANDMARK | 內容區的語意地標：麵包屑 `nav`、分頁條 `nav`、頁內側欄 `aside`、看板欄 `header`、登入頁 `aside` | 掃描規則區分外殼版面與內容地標，或 kit 提供 Landmark／Breadcrumb 元件 |

## 1.4.0 清查（2026-12-10）
- 1.4.0 的變更（搜尋欄縮小、點擊區放大、桌面工具箱鈕移除、側欄指令鈕、精簡文字）沒有取代任何一項 `KIT-GAP`；SG-TOUCH 仍負責 `[data-pagebar]` 與列表的 44px 最小點擊區，全部保留。
- 已套用「精簡文字」：搜尋佔位、登入與連線錯誤、GitHub／Google 錯誤、KiCad 報告、編輯器佔位等 16 條字串改為一句。

## 1.5.0 清查（2026-12-10）
- 1.5.0 的變更（`AppShell` 預設 `sidebarMode="dual"` 雙軌極簡圖示側欄、`SideNavGroup.icon`、`--ui-sidebar-rail`）沒有取代任何一項 `KIT-GAP`，現有標註全部保留；專案內無自行客製的側欄外殼或工具箱入口。
- 已於 `components/app/Shell.tsx` 採用預設 `sidebarMode="dual"` 並為 `nav` 群組補上 `SideNavGroup.icon`。
