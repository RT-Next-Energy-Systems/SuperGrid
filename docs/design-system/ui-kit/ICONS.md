# 常用圖示語意對照表（ICONS）

本表為 RTnexen 全系列產品的**唯一圖示語意標準**（程式對照定義於 [`icons.ts`](icons.ts)），避免同一功能在不同頁面或專案使用不同圖示造成視覺割裂。

- **基底與合併原則**：以 **SuperGrid** 圖示表為基底（137 項），合併 **KIVO** 擴充（27 項，同義衝突一律以 SuperGrid 命名與圖示為準，舊鍵收錄於文末別名對照表），並補齊常用介面圖示（87 項），共 **251 項**。
- **圖示庫與風格**：統一採用 [Solar Icons](https://www.npmjs.com/package/@solar-icons/react)（`@solar-icons/react/linear`，Linear 線性風格）；僅「實心切換態」（`unfavorite`、`bookmarkFilled`、`heartFilled`）使用 `@solar-icons/react/bold`。
- **零執行期相依**：`ui-kit/icons.ts` 僅匯出純資料與型別（`ICON_REGISTRY`、`ICON_ALIASES`、`IconName` 等），不引入 `@solar-icons/react`；使用方於專案內建立單一 `glyphs.ts` 僅 import 實際用到的圖示（確保 tree-shaking），**禁止一般元件直接 `import ... from "@solar-icons/react"`**（`check-project.mjs` 會檢查警告）。
- **禁止取代規則**：不得用文字字元（`＋`、`×`、`⋯`、`←`）或 emoji 取代系統圖示；圖示尺寸由 `ui.css`（`--ui-icon-xs` ~ `--ui-icon-xl`）統一控制，呼叫端傳入 `icon={<G.add />}` 時不必手寫 `size`。

## 使用方接入方式

1. 安裝圖示庫：`npm i @solar-icons/react`
2. 在專案內建立單一登錄檔（例：`src/components/app/glyphs.ts`），依本表匯入專案會用到的圖示：

```tsx
import { AddIcon, CloseIcon, MagnifierIcon, ArrowLeftIcon, AltArrowDownIcon, CheckIcon } from "@solar-icons/react/linear";
import { StarIcon as StarIconBold } from "@solar-icons/react/bold";
import type { IconName } from "@/ui-kit/icons";

export const G = {
  add: AddIcon,
  close: CloseIcon,
  search: MagnifierIcon,
  back: ArrowLeftIcon,
  chevronDown: AltArrowDownIcon,
  check: CheckIcon,
  unfavorite: StarIconBold,
} satisfies Partial<Record<IconName, unknown>>;
```

3. 於應用根層接進 `<UIProvider>`，讓 kit 內建控制項也統一使用 Solar Icons：

```tsx
<UIProvider
  icons={{
    close: <G.close />,
    search: <G.search />,
    back: <G.back />,
    chevronDown: <G.chevronDown />,
    check: <G.check />,
  }}
>
```

4. 若專案需要本表尚未收錄的語意，請依 [`AGENTS.md`](AGENTS.md) 提報 `kit-request` 納入本表，不各自發明不同圖示。

---

## 動作（action）（76）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `add` | `AddIcon` | `linear` | 新增 | SuperGrid |
| `minus` | `MinusIcon` | `linear` | 減少／移除項目 | KIVO |
| `edit` | `PenIcon` | `linear` | 編輯／改名 | SuperGrid |
| `remove` | `TrashBinMinimalisticIcon` | `linear` | 刪除／移至垃圾桶 | SuperGrid |
| `close` | `CloseIcon` | `linear` | 關閉／移除標籤 | SuperGrid |
| `check` | `CheckIcon` | `linear` | 確認／已選 | SuperGrid |
| `more` | `MenuDotsIcon` | `linear` | 更多動作（水平） | SuperGrid |
| `moreVertical` | `MenuDotsVerticalIcon` | `linear` | 更多動作（垂直） | Kit 常用 |
| `copy` | `CopyIcon` | `linear` | 複製 | SuperGrid |
| `duplicate` | `CopyAddIcon` | `linear` | 建立副本 | SuperGrid |
| `paste` | `ClipboardPasteIcon` | `linear` | 貼上 | Kit 常用 |
| `cut` | `ScissorsIcon` | `linear` | 剪下 | Kit 常用 |
| `crop` | `CropIcon` | `linear` | 裁切 | Kit 常用 |
| `move` | `MoveIcon` | `linear` | 移動至 | SuperGrid |
| `transfer` | `RoundTransferHorizontalIcon` | `linear` | 調撥／轉換 | KIVO |
| `undo` | `UndoLeftIcon` | `linear` | 復原／還原 | SuperGrid |
| `redo` | `UndoRightIcon` | `linear` | 重做 | KIVO |
| `reset` | `RestartIcon` | `linear` | 重設／還原預設 | KIVO |
| `rotateLeft` | `RotateAnticlockwiseIcon` | `linear` | 逆時針旋轉 | Kit 常用 |
| `rotateRight` | `RotateClockwiseIcon` | `linear` | 順時針旋轉 | Kit 常用 |
| `history` | `HistoryIcon` | `linear` | 版本紀錄／歷史 | SuperGrid |
| `save` | `DisketteIcon` | `linear` | 儲存 | Kit 常用 |
| `saveTemplate` | `BookmarkPlusIcon` | `linear` | 存為範本 | SuperGrid |
| `share` | `ShareIcon` | `linear` | 分享 | Kit 常用 |
| `send` | `SendSquareIcon` | `linear` | 傳送／送出 | Kit 常用 |
| `reply` | `ReplyIcon` | `linear` | 回覆 | Kit 常用 |
| `link` | `LinkIcon` | `linear` | 連結／網址 | SuperGrid |
| `external` | `ArrowRightUpIcon` | `linear` | 外部連結／開新分頁 | SuperGrid |
| `search` | `MagnifierIcon` | `linear` | 搜尋 | SuperGrid |
| `settings` | `SettingsIcon` | `linear` | 設定 | SuperGrid |
| `filter` | `FilterIcon` | `linear` | 篩選 | SuperGrid |
| `sort` | `SortVerticalIcon` | `linear` | 排序 | SuperGrid |
| `sortAsc` | `SortFromBottomToTopIcon` | `linear` | 升冪排序 | SuperGrid |
| `sortDesc` | `SortFromTopToBottomIcon` | `linear` | 降冪排序 | SuperGrid |
| `moveUp` | `ArrowUpIcon` | `linear` | 上移 | SuperGrid |
| `moveDown` | `ArrowDownIcon` | `linear` | 下移 | SuperGrid |
| `group` | `UsersGroupTwoRoundedIcon` | `linear` | 分組 | SuperGrid |
| `properties` | `Tuning2Icon` | `linear` | 屬性／欄位設定 | SuperGrid |
| `layout` | `WidgetIcon` | `linear` | 版面配置 | SuperGrid |
| `columns` | `Columns3Icon` | `linear` | 欄位顯示 | SuperGrid |
| `palette` | `PaletteIcon` | `linear` | 外觀／色彩 | SuperGrid |
| `themeLight` | `SunIcon` | `linear` | 淺色主題 | Kit 常用 |
| `themeDark` | `MoonIcon` | `linear` | 深色主題 | Kit 常用 |
| `themeSystem` | `ContrastIcon` | `linear` | 跟隨系統主題 | Kit 常用 |
| `download` | `DownloadMinimalisticIcon` | `linear` | 下載 | SuperGrid |
| `upload` | `UploadMinimalisticIcon` | `linear` | 上傳 | SuperGrid |
| `import` | `ImportIcon` | `linear` | 匯入 | Kit 常用 |
| `export` | `ExportIcon` | `linear` | 匯出 | Kit 常用 |
| `hide` | `EyeClosedIcon` | `linear` | 隱藏 | SuperGrid |
| `show` | `EyeIcon` | `linear` | 顯示／預覽 | SuperGrid |
| `wrapText` | `TextAlignLeftIcon` | `linear` | 自動換行 | KIVO |
| `grip` | `GripVerticalIcon` | `linear` | 拖曳把手 | SuperGrid |
| `sync` | `RefreshIcon` | `linear` | 重新整理／同步 | SuperGrid |
| `login` | `LoginIcon` | `linear` | 登入 | Kit 常用 |
| `logout` | `LogoutIcon` | `linear` | 登出／撤銷裝置 | SuperGrid |
| `lock` | `LockIcon` | `linear` | 鎖定／唯讀 | SuperGrid |
| `unlock` | `LockUnlockedIcon` | `linear` | 解鎖 | Kit 常用 |
| `inbox` | `LetterIcon` | `linear` | 收件匣／信箱 | SuperGrid |
| `pullRequest` | `GitPullRequestIcon` | `linear` | Pull Request | SuperGrid |
| `print` | `PrinterIcon` | `linear` | 列印 | SuperGrid |
| `math` | `GraphIcon` | `linear` | 數學公式／曲線 | SuperGrid |
| `diagram` | `WorkflowIcon` | `linear` | 流程圖／圖表 | SuperGrid |
| `calculator` | `CalculatorIcon` | `linear` | 計算器 | KIVO |
| `markAllRead` | `CheckReadIcon` | `linear` | 全部標記已讀 | SuperGrid |
| `addIcon` | `EmojiFunnyCircleIcon` | `linear` | 選擇圖示／表情 | SuperGrid |
| `zoomIn` | `MagnifierZoomInIcon` | `linear` | 放大 | SuperGrid |
| `zoomOut` | `MagnifierZoomOutIcon` | `linear` | 縮小 | SuperGrid |
| `fit` | `FullScreenIcon` | `linear` | 符合視窗 | SuperGrid |
| `expandView` | `MaximizeIcon` | `linear` | 全螢幕展開 | SuperGrid |
| `collapseView` | `MinimizeIcon` | `linear` | 全螢幕收合 | SuperGrid |
| `pin` | `PinIcon` | `linear` | 釘選 | SuperGrid |
| `unpin` | `PinOffIcon` | `linear` | 取消釘選 | SuperGrid |
| `help` | `QuestionCircleIcon` | `linear` | 說明／常見問題 | Kit 常用 |
| `power` | `PowerIcon` | `linear` | 電源／啟停 | Kit 常用 |
| `scan` | `ScannerIcon` | `linear` | 掃描 | Kit 常用 |
| `qrCode` | `QrCodeIcon` | `linear` | QR Code | Kit 常用 |

## 導覽與方向（navigation）（16）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `home` | `Home2Icon` | `linear` | 首頁 | Kit 常用 |
| `back` | `ArrowLeftIcon` | `linear` | 返回上一層 | Kit 常用 |
| `forward` | `ArrowRightIcon` | `linear` | 前往／下一步 | Kit 常用 |
| `menu` | `HamburgerMenuIcon` | `linear` | 主選單 | SuperGrid |
| `sidebarOpen` | `PanelLeftOpenIcon` | `linear` | 展開左側欄 | SuperGrid |
| `sidebarClose` | `PanelLeftCloseIcon` | `linear` | 收合左側欄 | SuperGrid |
| `sidebarRightOpen` | `PanelRightOpenIcon` | `linear` | 展開右側欄 | Kit 常用 |
| `sidebarRightClose` | `PanelRightCloseIcon` | `linear` | 收合右側欄 | Kit 常用 |
| `chevronRight` | `AltArrowRightIcon` | `linear` | 向右／收合箭頭 | SuperGrid |
| `chevronDown` | `AltArrowDownIcon` | `linear` | 向下／展開箭頭 | SuperGrid |
| `chevronLeft` | `AltArrowLeftIcon` | `linear` | 向左箭頭 | SuperGrid |
| `chevronUp` | `AltArrowUpIcon` | `linear` | 向上箭頭 | Kit 常用 |
| `command` | `CommandIcon` | `linear` | 指令面板 | Kit 常用 |
| `overview` | `Widget2Icon` | `linear` | 總覽／儀表板 | SuperGrid |
| `toolbox` | `ToolboxIcon` | `linear` | 工具箱 | SuperGrid |
| `calendarPage` | `CalendarIcon` | `linear` | 日曆頁 | SuperGrid |

## 實體與資源（entity）（56）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `department` | `BuildingsIcon` | `linear` | 部門／組織 | SuperGrid |
| `manufacturer` | `BuildingsIcon` | `linear` | 製造商／供應商 | KIVO |
| `component` | `CpuIcon` | `linear` | 電子元件（KiCad） | SuperGrid |
| `model3d` | `BoxIcon` | `linear` | 3D 模型 | SuperGrid |
| `box` | `BoxIcon` | `linear` | 包裝／料盒 | KIVO |
| `inventory` | `BoxIcon` | `linear` | 庫存 | KIVO |
| `archive` | `BoxIcon` | `linear` | 封存 | KIVO |
| `project` | `FolderIcon` | `linear` | 專案／資料夾 | SuperGrid |
| `category` | `FolderIcon` | `linear` | 分類 | KIVO |
| `folderAdd` | `FolderPlusIcon` | `linear` | 新增資料夾 | Kit 常用 |
| `folderOpen` | `FolderOpenIcon` | `linear` | 展開資料夾 | Kit 常用 |
| `location` | `FolderTreeIcon` | `linear` | 儲位／階層位置 | KIVO |
| `kb` | `BookIcon` | `linear` | 知識庫 | SuperGrid |
| `page` | `DocumentTextIcon` | `linear` | 文件／知識庫頁面 | SuperGrid |
| `file` | `FileIcon` | `linear` | 檔案 | Kit 常用 |
| `fileAdd` | `DocumentAddIcon` | `linear` | 新增檔案 | Kit 常用 |
| `database` | `DatabaseIcon` | `linear` | 資料庫 | SuperGrid |
| `members` | `UsersGroupRoundedIcon` | `linear` | 成員與角色 | SuperGrid |
| `server` | `ServerIcon` | `linear` | 伺服器狀態 | SuperGrid |
| `ai` | `BotIcon` | `linear` | AI 助理／存取 | SuperGrid |
| `sparkle` | `StarsMinimalisticIcon` | `linear` | AI 生成／智慧推薦 | Kit 常用 |
| `integrations` | `PlugIcon` | `linear` | 外部整合 | SuperGrid |
| `eda` | `PlugCircleIcon` | `linear` | EDA 整合／連接器 | KIVO |
| `invitations` | `MailboxIcon` | `linear` | 邀請 | SuperGrid |
| `account` | `UserCircleIcon` | `linear` | 帳號設定 | SuperGrid |
| `userAdd` | `UserPlusRoundedIcon` | `linear` | 新增成員 | Kit 常用 |
| `userCheck` | `UserCheckRoundedIcon` | `linear` | 已驗證成員 | Kit 常用 |
| `userBlock` | `UserBlockRoundedIcon` | `linear` | 停用成員 | Kit 常用 |
| `task` | `ChecklistIcon` | `linear` | 任務／待辦 | SuperGrid |
| `note` | `StickerSquareIcon` | `linear` | 便利貼／隨手記事（與 `page` 文件、`task` 任務、`bookmark` 書籤區分） | SuperGrid |
| `audit` | `ClockCircleIcon` | `linear` | 稽核紀錄 | KIVO |
| `favorite` | `StarIcon` | `linear` | 加入最愛（未選） | SuperGrid |
| `unfavorite` | `StarIcon` | `bold` | 取消最愛（已選） | SuperGrid |
| `bookmark` | `BookmarkIcon` | `linear` | 書籤（未選） | Kit 常用 |
| `bookmarkFilled` | `BookmarkIcon` | `bold` | 書籤（已選） | Kit 常用 |
| `heart` | `HeartIcon` | `linear` | 喜歡（未選） | Kit 常用 |
| `heartFilled` | `HeartIcon` | `bold` | 喜歡（已選） | Kit 常用 |
| `like` | `LikeIcon` | `linear` | 讚 | Kit 常用 |
| `dislike` | `DislikeIcon` | `linear` | 倒讚 | Kit 常用 |
| `notification` | `BellIcon` | `linear` | 通知 | Kit 常用 |
| `notificationOff` | `BellOffIcon` | `linear` | 靜音通知 | Kit 常用 |
| `comment` | `ChatRoundLineIcon` | `linear` | 留言／討論 | Kit 常用 |
| `tag` | `TagIcon` | `linear` | 標籤 | Kit 常用 |
| `key` | `KeyIcon` | `linear` | 金鑰／權限憑證 | Kit 常用 |
| `shield` | `ShieldIcon` | `linear` | 安全性 | Kit 常用 |
| `shieldCheck` | `ShieldCheckIcon` | `linear` | 安全驗證通過 | Kit 常用 |
| `image` | `GalleryMinimalisticIcon` | `linear` | 圖片 | SuperGrid |
| `addImage` | `GalleryAddIcon` | `linear` | 新增圖片 | SuperGrid |
| `attachment` | `PaperclipIcon` | `linear` | 附件 | SuperGrid |
| `gitBranch` | `GitBranchIcon` | `linear` | Git 分支 | Kit 常用 |
| `gitCommit` | `GitCommitIcon` | `linear` | Git 提交 | Kit 常用 |
| `gitMerge` | `GitMergeIcon` | `linear` | Git 合併 | Kit 常用 |
| `gitDiff` | `GitDiffIcon` | `linear` | Git 差異 | Kit 常用 |
| `terminal` | `CodeSquareIcon` | `linear` | 終端機／CLI | Kit 常用 |
| `bug` | `BugIcon` | `linear` | 缺陷／Bug | Kit 常用 |
| `wrench` | `WrenchIcon` | `linear` | 維護／工具 | Kit 常用 |

## 檢視與圖表（view）（11）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `viewTable` | `TableIcon` | `linear` | 表格檢視 | SuperGrid |
| `viewBoard` | `KanbanIcon` | `linear` | 看板檢視 | SuperGrid |
| `viewList` | `ListIcon` | `linear` | 清單檢視 | SuperGrid |
| `viewGallery` | `GalleryIcon` | `linear` | 圖庫檢視 | SuperGrid |
| `viewCalendar` | `CalendarIcon` | `linear` | 日曆檢視 | SuperGrid |
| `viewTimeline` | `ChartGanttIcon` | `linear` | 時間軸檢視 | SuperGrid |
| `viewForm` | `ClipboardListIcon` | `linear` | 表單檢視 | SuperGrid |
| `viewChart` | `PieChartIcon` | `linear` | 圓餅圖／統計檢視 | SuperGrid |
| `chartBar` | `Chart2Icon` | `linear` | 長條圖 | Kit 常用 |
| `trendUp` | `GraphUpIcon` | `linear` | 上升趨勢 | Kit 常用 |
| `trendDown` | `GraphDownIcon` | `linear` | 下降趨勢 | Kit 常用 |

## 裝置與連線（device）（12）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `phone` | `SmartphoneIcon` | `linear` | 手機 | SuperGrid |
| `tablet` | `TabletIcon` | `linear` | 平板 | SuperGrid |
| `desktop` | `MonitorIcon` | `linear` | 電腦 | SuperGrid |
| `keyboard` | `KeyboardIcon` | `linear` | 鍵盤／快捷鍵 | Kit 常用 |
| `usb` | `UsbIcon` | `linear` | USB 裝置 | Kit 常用 |
| `wifi` | `WiFiIcon` | `linear` | Wi-Fi 連線 | Kit 常用 |
| `bluetooth` | `BluetoothIcon` | `linear` | 藍牙 | Kit 常用 |
| `cloud` | `CloudIcon` | `linear` | 雲端 | Kit 常用 |
| `cloudUpload` | `CloudUploadIcon` | `linear` | 上傳至雲端 | Kit 常用 |
| `cloudDownload` | `CloudDownloadIcon` | `linear` | 從雲端下載 | Kit 常用 |
| `globe` | `GlobalIcon` | `linear` | 語言／全球／公開 | Kit 常用 |
| `mapPin` | `MapPointIcon` | `linear` | 地點／座標 | Kit 常用 |

## 狀態與同步（status）（11）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `ok` | `CheckCircleIcon` | `linear` | 成功／正常 | SuperGrid |
| `fail` | `CloseCircleIcon` | `linear` | 失敗／錯誤 | SuperGrid |
| `idle` | `CircleDashedIcon` | `linear` | 待機／未開始 | SuperGrid |
| `warning` | `DangerTriangleIcon` | `linear` | 警告 | SuperGrid |
| `offline` | `WiFiOffIcon` | `linear` | 離線 | SuperGrid |
| `info` | `InfoCircleIcon` | `linear` | 資訊提示 | SuperGrid |
| `syncOk` | `CheckCircleIcon` | `linear` | 同步完成 | SuperGrid |
| `syncPending` | `ClockCircleIcon` | `linear` | 待同步 | SuperGrid |
| `syncFailed` | `DangerCircleIcon` | `linear` | 同步失敗 | SuperGrid |
| `shieldWarning` | `ShieldWarningIcon` | `linear` | 安全警告／ESD 防護 | KIVO |
| `forbidden` | `ForbiddenCircleIcon` | `linear` | 禁止／無權限 | Kit 常用 |

## 外部整合（integration）（3）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `slack` | `PlugCircleIcon` | `linear` | Slack 整合 | SuperGrid |
| `discord` | `ChatRoundDotsIcon` | `linear` | Discord 整合 | SuperGrid |
| `zulip` | `SendSquareIcon` | `linear` | Zulip 整合 | SuperGrid |

## 編輯器（editor）（21）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `bold` | `TextBoldIcon` | `linear` | 粗體 | SuperGrid |
| `italic` | `TextItalicIcon` | `linear` | 斜體 | SuperGrid |
| `underline` | `TextUnderlineIcon` | `linear` | 底線 | SuperGrid |
| `strike` | `TextCrossIcon` | `linear` | 刪除線 | SuperGrid |
| `highlight` | `HighlighterIcon` | `linear` | 螢光標示 | SuperGrid |
| `turnInto` | `RoundTransferHorizontalIcon` | `linear` | 轉換區塊類型 | SuperGrid |
| `outline` | `TextAlignLeftIcon` | `linear` | 文件目錄／大綱 | SuperGrid |
| `code` | `CodeIcon` | `linear` | 程式碼 | SuperGrid |
| `h1` | `TextHeadingIcon` | `linear` | 標題 1 | SuperGrid |
| `h2` | `TextHeadingIcon` | `linear` | 標題 2 | SuperGrid |
| `h3` | `TextHeadingIcon` | `linear` | 標題 3 | SuperGrid |
| `h4` | `TextHeadingIcon` | `linear` | 標題 4 | SuperGrid |
| `bulletList` | `ListUnorderedIcon` | `linear` | 項目符號清單 | SuperGrid |
| `orderedList` | `ListOrderedIcon` | `linear` | 編號清單 | SuperGrid |
| `quote` | `QuoteIcon` | `linear` | 引言 | SuperGrid |
| `divider` | `MinusIcon` | `linear` | 分隔線 | SuperGrid |
| `callout` | `LightbulbIcon` | `linear` | 提示框／靈感 | SuperGrid |
| `tree` | `FolderTreeIcon` | `linear` | 子頁面樹 | SuperGrid |
| `tableBlock` | `TableIcon` | `linear` | 表格區塊 | SuperGrid |
| `mention` | `MentionCircleIcon` | `linear` | 提及（@） | SuperGrid |
| `text` | `TextFieldIcon` | `linear` | 純文字 | SuperGrid |

## 資料庫屬性與時間（property）（19）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `calendar` | `CalendarIcon` | `linear` | 日期 | SuperGrid |
| `calendarAdd` | `CalendarAddIcon` | `linear` | 新增行程／排程 | Kit 常用 |
| `time` | `ClockCircleIcon` | `linear` | 時間 | SuperGrid |
| `alarm` | `AlarmIcon` | `linear` | 提醒／鬧鐘 | Kit 常用 |
| `hourglass` | `HourglassIcon` | `linear` | 等待中／逾時 | Kit 常用 |
| `stopwatch` | `StopwatchIcon` | `linear` | 計時／耗時 | Kit 常用 |
| `number` | `HashtagIcon` | `linear` | 數字 | SuperGrid |
| `rating` | `StarIcon` | `linear` | 評分 | SuperGrid |
| `checkbox` | `CheckSquareIcon` | `linear` | 核取方塊 | SuperGrid |
| `multiSelect` | `ChecklistMinimalisticIcon` | `linear` | 多選 | SuperGrid |
| `status` | `RecordCircleIcon` | `linear` | 狀態 | SuperGrid |
| `milestone` | `FlagIcon` | `linear` | 里程碑 | SuperGrid |
| `person` | `UserIcon` | `linear` | 負責人／人員 | SuperGrid |
| `editor` | `UserPenIcon` | `linear` | 編輯者 | SuperGrid |
| `propId` | `FingerprintIcon` | `linear` | 唯一識別碼（ID） | SuperGrid |
| `propPhone` | `PhoneIcon` | `linear` | 電話 | SuperGrid |
| `rollup` | `CalculatorMinimalisticIcon` | `linear` | 彙總（Rollup） | SuperGrid |
| `formula` | `BracesIcon` | `linear` | 公式（Formula） | SuperGrid |
| `button` | `CursorClickIcon` | `linear` | 動作按鈕 | SuperGrid |

## 工程與硬體計算（hardware）（12）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `ruler` | `RulerIcon` | `linear` | 尺寸／線寬量測 | KIVO |
| `pulse` | `PulseIcon` | `linear` | 訊號／波形 | KIVO |
| `routing` | `RoutingIcon` | `linear` | 走線／過孔（Via） | KIVO |
| `bolt` | `BoltIcon` | `linear` | 電力／電壓電流 | KIVO |
| `divide` | `DivideIcon` | `linear` | 分壓／比例 | KIVO |
| `layers` | `LayersIcon` | `linear` | 疊層（PCB 層數） | KIVO |
| `magnet` | `MagnetIcon` | `linear` | 電感／磁場 | KIVO |
| `thermometer` | `ThermometerIcon` | `linear` | 溫度／散熱 | KIVO |
| `battery` | `BatteryFullIcon` | `linear` | 電池／續航 | KIVO |
| `radar` | `Radar2Icon` | `linear` | 射頻／波長 | KIVO |
| `frame` | `FrameIcon` | `linear` | 封裝外框／SMD 電阻 | KIVO |
| `widgetGrid` | `Widget5Icon` | `linear` | 陣列／SMD 電容 | KIVO |

## 媒體控制（media）（9）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `play` | `PlayIcon` | `linear` | 播放／執行 | Kit 常用 |
| `pause` | `PauseIcon` | `linear` | 暫停 | Kit 常用 |
| `stop` | `StopIcon` | `linear` | 停止 | Kit 常用 |
| `volume` | `VolumeLoudIcon` | `linear` | 音量 | Kit 常用 |
| `mute` | `VolumeOffIcon` | `linear` | 靜音 | Kit 常用 |
| `mic` | `MicrophoneIcon` | `linear` | 麥克風 | Kit 常用 |
| `micOff` | `MicrophoneOffIcon` | `linear` | 關閉麥克風 | Kit 常用 |
| `camera` | `CameraIcon` | `linear` | 相機／拍照 | Kit 常用 |
| `video` | `VideocameraIcon` | `linear` | 錄影／視訊 | Kit 常用 |

## 商務與帳務（commerce）（5）

| 語意鍵（`IconName`） | Solar Icon | 權重 | 用途說明 | 來源 |
|---|---|---|---|---|
| `wallet` | `WalletIcon` | `linear` | 錢包／帳務 | Kit 常用 |
| `creditCard` | `CardIcon` | `linear` | 付款／信用卡 | Kit 常用 |
| `cart` | `CartIcon` | `linear` | 採購清單／購物車 | Kit 常用 |
| `currency` | `DollarMinimalisticIcon` | `linear` | 金額／幣別 | Kit 常用 |
| `percent` | `PercentIcon` | `linear` | 百分比／折扣 | Kit 常用 |

---

## 別名與統一對照表（`ICON_ALIASES`，共 37 項）

以下為 KIVO 既有專案中的同義鍵或前綴鍵；衝突與重疊處一律以 SuperGrid 規範主鍵為準，專案升級時建議逐步收斂至規範主鍵（或以 `resolveCanonicalIconName()` 轉換）：

| 舊別名 | 規範主鍵（`IconName`） | 對應 Solar Icon |
|---|---|---|
| `trash` | `remove` | `TrashBinMinimalisticIcon` |
| `eyeOff` | `hide` | `EyeClosedIcon` |
| `eye` | `show` | `EyeIcon` |
| `maximize` | `expandView` | `MaximizeIcon` |
| `document` | `page` | `DocumentTextIcon` |
| `clock` | `time` | `ClockCircleIcon` |
| `propTitle` | `page` | `DocumentTextIcon` |
| `propText` | `text` | `TextFieldIcon` |
| `propNumber` | `number` | `HashtagIcon` |
| `propSelect` | `chevronDown` | `AltArrowDownIcon` |
| `propMulti` | `multiSelect` | `ChecklistMinimalisticIcon` |
| `propStatus` | `status` | `RecordCircleIcon` |
| `propDate` | `calendar` | `CalendarIcon` |
| `propPerson` | `person` | `UserIcon` |
| `propCheckbox` | `checkbox` | `CheckSquareIcon` |
| `propUrl` | `link` | `LinkIcon` |
| `propEmail` | `inbox` | `LetterIcon` |
| `propFiles` | `attachment` | `PaperclipIcon` |
| `propRelation` | `external` | `ArrowRightUpIcon` |
| `propRollup` | `rollup` | `CalculatorMinimalisticIcon` |
| `propFormula` | `formula` | `BracesIcon` |
| `calcRuler` | `ruler` | `RulerIcon` |
| `calcPulse` | `pulse` | `PulseIcon` |
| `calcVia` | `routing` | `RoutingIcon` |
| `calcBolt` | `bolt` | `BoltIcon` |
| `calcDivide` | `divide` | `DivideIcon` |
| `calcBulb` | `callout` | `LightbulbIcon` |
| `calcSmdR` | `frame` | `FrameIcon` |
| `calcSmdC` | `widgetGrid` | `Widget5Icon` |
| `calcShield` | `shieldWarning` | `ShieldWarningIcon` |
| `calcBattery` | `battery` | `BatteryFullIcon` |
| `calcLayers` | `layers` | `LayersIcon` |
| `calcMagnet` | `magnet` | `MagnetIcon` |
| `calcTemp` | `thermometer` | `ThermometerIcon` |
| `calcHash` | `number` | `HashtagIcon` |
| `calcWire` | `integrations` | `PlugIcon` |
| `calcWave` | `radar` | `Radar2Icon` |
