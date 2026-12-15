// RTnexen UI Kit 常用圖示語意對照表（零執行期相依，純資料與型別）。
// 基底為 SuperGrid 語意表，合併 KIVO 擴充（衝突以 SuperGrid 為準），並補齊常用介面圖示。
// 搭配 @solar-icons/react/linear（僅實心切換態如 unfavorite / bookmarkFilled / heartFilled 使用 /bold）。
// 使用方應在專案內建立單一 glyphs.ts 集中 import 實際用到的圖示，禁止元件直接 import @solar-icons/react。

export type IconWeight = "linear" | "bold";

export type IconCategory =
  | "action"
  | "navigation"
  | "entity"
  | "view"
  | "device"
  | "status"
  | "integration"
  | "editor"
  | "property"
  | "hardware"
  | "media"
  | "commerce";

export interface IconSpec {
  /** @solar-icons/react 匯出名稱 */
  readonly solar: string;
  /** 權重：預設 linear，實心切換態為 bold */
  readonly weight: IconWeight;
  /** 所屬分類 */
  readonly category: IconCategory;
  /** 繁體中文語意說明 */
  readonly label: string;
  /** 來源標記 */
  readonly source: "supergrid" | "kivo" | "kit";
}

export const ICON_REGISTRY = {
  // ── 動作（action）──
  add: { solar: "AddIcon", weight: "linear", category: "action", label: "新增", source: "supergrid" },
  minus: { solar: "MinusIcon", weight: "linear", category: "action", label: "減少／移除項目", source: "kivo" },
  edit: { solar: "PenIcon", weight: "linear", category: "action", label: "編輯／改名", source: "supergrid" },
  remove: { solar: "TrashBinMinimalisticIcon", weight: "linear", category: "action", label: "刪除／移至垃圾桶", source: "supergrid" },
  close: { solar: "CloseIcon", weight: "linear", category: "action", label: "關閉／移除標籤", source: "supergrid" },
  check: { solar: "CheckIcon", weight: "linear", category: "action", label: "確認／已選", source: "supergrid" },
  more: { solar: "MenuDotsIcon", weight: "linear", category: "action", label: "更多動作（水平）", source: "supergrid" },
  moreVertical: { solar: "MenuDotsVerticalIcon", weight: "linear", category: "action", label: "更多動作（垂直）", source: "kit" },
  copy: { solar: "CopyIcon", weight: "linear", category: "action", label: "複製", source: "supergrid" },
  duplicate: { solar: "CopyAddIcon", weight: "linear", category: "action", label: "建立副本", source: "supergrid" },
  paste: { solar: "ClipboardPasteIcon", weight: "linear", category: "action", label: "貼上", source: "kit" },
  cut: { solar: "ScissorsIcon", weight: "linear", category: "action", label: "剪下", source: "kit" },
  crop: { solar: "CropIcon", weight: "linear", category: "action", label: "裁切", source: "kit" },
  move: { solar: "MoveIcon", weight: "linear", category: "action", label: "移動至", source: "supergrid" },
  transfer: { solar: "RoundTransferHorizontalIcon", weight: "linear", category: "action", label: "調撥／轉換", source: "kivo" },
  undo: { solar: "UndoLeftIcon", weight: "linear", category: "action", label: "復原／還原", source: "supergrid" },
  redo: { solar: "UndoRightIcon", weight: "linear", category: "action", label: "重做", source: "kivo" },
  reset: { solar: "RestartIcon", weight: "linear", category: "action", label: "重設／還原預設", source: "kivo" },
  rotateLeft: { solar: "RotateAnticlockwiseIcon", weight: "linear", category: "action", label: "逆時針旋轉", source: "kit" },
  rotateRight: { solar: "RotateClockwiseIcon", weight: "linear", category: "action", label: "順時針旋轉", source: "kit" },
  history: { solar: "HistoryIcon", weight: "linear", category: "action", label: "版本紀錄／歷史", source: "supergrid" },
  save: { solar: "DisketteIcon", weight: "linear", category: "action", label: "儲存", source: "kit" },
  saveTemplate: { solar: "BookmarkPlusIcon", weight: "linear", category: "action", label: "存為範本", source: "supergrid" },
  share: { solar: "ShareIcon", weight: "linear", category: "action", label: "分享", source: "kit" },
  send: { solar: "SendSquareIcon", weight: "linear", category: "action", label: "傳送／送出", source: "kit" },
  reply: { solar: "ReplyIcon", weight: "linear", category: "action", label: "回覆", source: "kit" },
  link: { solar: "LinkIcon", weight: "linear", category: "action", label: "連結／網址", source: "supergrid" },
  external: { solar: "ArrowRightUpIcon", weight: "linear", category: "action", label: "外部連結／開新分頁", source: "supergrid" },
  search: { solar: "MagnifierIcon", weight: "linear", category: "action", label: "搜尋", source: "supergrid" },
  settings: { solar: "SettingsIcon", weight: "linear", category: "action", label: "設定", source: "supergrid" },
  filter: { solar: "FilterIcon", weight: "linear", category: "action", label: "篩選", source: "supergrid" },
  sort: { solar: "SortVerticalIcon", weight: "linear", category: "action", label: "排序", source: "supergrid" },
  sortAsc: { solar: "SortFromBottomToTopIcon", weight: "linear", category: "action", label: "升冪排序", source: "supergrid" },
  sortDesc: { solar: "SortFromTopToBottomIcon", weight: "linear", category: "action", label: "降冪排序", source: "supergrid" },
  moveUp: { solar: "ArrowUpIcon", weight: "linear", category: "action", label: "上移", source: "supergrid" },
  moveDown: { solar: "ArrowDownIcon", weight: "linear", category: "action", label: "下移", source: "supergrid" },
  group: { solar: "UsersGroupTwoRoundedIcon", weight: "linear", category: "action", label: "分組", source: "supergrid" },
  properties: { solar: "Tuning2Icon", weight: "linear", category: "action", label: "屬性／欄位設定", source: "supergrid" },
  layout: { solar: "WidgetIcon", weight: "linear", category: "action", label: "版面配置", source: "supergrid" },
  columns: { solar: "Columns3Icon", weight: "linear", category: "action", label: "欄位顯示", source: "supergrid" },
  palette: { solar: "PaletteIcon", weight: "linear", category: "action", label: "外觀／色彩", source: "supergrid" },
  themeLight: { solar: "SunIcon", weight: "linear", category: "action", label: "淺色主題", source: "kit" },
  themeDark: { solar: "MoonIcon", weight: "linear", category: "action", label: "深色主題", source: "kit" },
  themeSystem: { solar: "ContrastIcon", weight: "linear", category: "action", label: "跟隨系統主題", source: "kit" },
  download: { solar: "DownloadMinimalisticIcon", weight: "linear", category: "action", label: "下載", source: "supergrid" },
  upload: { solar: "UploadMinimalisticIcon", weight: "linear", category: "action", label: "上傳", source: "supergrid" },
  import: { solar: "ImportIcon", weight: "linear", category: "action", label: "匯入", source: "kit" },
  export: { solar: "ExportIcon", weight: "linear", category: "action", label: "匯出", source: "kit" },
  hide: { solar: "EyeClosedIcon", weight: "linear", category: "action", label: "隱藏", source: "supergrid" },
  show: { solar: "EyeIcon", weight: "linear", category: "action", label: "顯示／預覽", source: "supergrid" },
  wrapText: { solar: "TextAlignLeftIcon", weight: "linear", category: "action", label: "自動換行", source: "kivo" },
  grip: { solar: "GripVerticalIcon", weight: "linear", category: "action", label: "拖曳把手", source: "supergrid" },
  sync: { solar: "RefreshIcon", weight: "linear", category: "action", label: "重新整理／同步", source: "supergrid" },
  login: { solar: "LoginIcon", weight: "linear", category: "action", label: "登入", source: "kit" },
  logout: { solar: "LogoutIcon", weight: "linear", category: "action", label: "登出／撤銷裝置", source: "supergrid" },
  lock: { solar: "LockIcon", weight: "linear", category: "action", label: "鎖定／唯讀", source: "supergrid" },
  unlock: { solar: "LockUnlockedIcon", weight: "linear", category: "action", label: "解鎖", source: "kit" },
  inbox: { solar: "LetterIcon", weight: "linear", category: "action", label: "收件匣／信箱", source: "supergrid" },
  pullRequest: { solar: "GitPullRequestIcon", weight: "linear", category: "action", label: "Pull Request", source: "supergrid" },
  print: { solar: "PrinterIcon", weight: "linear", category: "action", label: "列印", source: "supergrid" },
  math: { solar: "GraphIcon", weight: "linear", category: "action", label: "數學公式／曲線", source: "supergrid" },
  diagram: { solar: "WorkflowIcon", weight: "linear", category: "action", label: "流程圖／圖表", source: "supergrid" },
  calculator: { solar: "CalculatorIcon", weight: "linear", category: "action", label: "計算器", source: "kivo" },
  markAllRead: { solar: "CheckReadIcon", weight: "linear", category: "action", label: "全部標記已讀", source: "supergrid" },
  addIcon: { solar: "EmojiFunnyCircleIcon", weight: "linear", category: "action", label: "選擇圖示／表情", source: "supergrid" },
  zoomIn: { solar: "MagnifierZoomInIcon", weight: "linear", category: "action", label: "放大", source: "supergrid" },
  zoomOut: { solar: "MagnifierZoomOutIcon", weight: "linear", category: "action", label: "縮小", source: "supergrid" },
  fit: { solar: "FullScreenIcon", weight: "linear", category: "action", label: "符合視窗", source: "supergrid" },
  expandView: { solar: "MaximizeIcon", weight: "linear", category: "action", label: "全螢幕展開", source: "supergrid" },
  collapseView: { solar: "MinimizeIcon", weight: "linear", category: "action", label: "全螢幕收合", source: "supergrid" },
  pin: { solar: "PinIcon", weight: "linear", category: "action", label: "釘選", source: "supergrid" },
  unpin: { solar: "PinOffIcon", weight: "linear", category: "action", label: "取消釘選", source: "supergrid" },
  help: { solar: "QuestionCircleIcon", weight: "linear", category: "action", label: "說明／常見問題", source: "kit" },
  power: { solar: "PowerIcon", weight: "linear", category: "action", label: "電源／啟停", source: "kit" },
  scan: { solar: "ScannerIcon", weight: "linear", category: "action", label: "掃描", source: "kit" },
  qrCode: { solar: "QrCodeIcon", weight: "linear", category: "action", label: "QR Code", source: "kit" },

  // ── 導覽與方向（navigation）──
  home: { solar: "Home2Icon", weight: "linear", category: "navigation", label: "首頁", source: "kit" },
  back: { solar: "ArrowLeftIcon", weight: "linear", category: "navigation", label: "返回上一層", source: "kit" },
  forward: { solar: "ArrowRightIcon", weight: "linear", category: "navigation", label: "前往／下一步", source: "kit" },
  menu: { solar: "HamburgerMenuIcon", weight: "linear", category: "navigation", label: "主選單", source: "supergrid" },
  sidebarOpen: { solar: "PanelLeftOpenIcon", weight: "linear", category: "navigation", label: "展開左側欄", source: "supergrid" },
  sidebarClose: { solar: "PanelLeftCloseIcon", weight: "linear", category: "navigation", label: "收合左側欄", source: "supergrid" },
  sidebarRightOpen: { solar: "PanelRightOpenIcon", weight: "linear", category: "navigation", label: "展開右側欄", source: "kit" },
  sidebarRightClose: { solar: "PanelRightCloseIcon", weight: "linear", category: "navigation", label: "收合右側欄", source: "kit" },
  chevronRight: { solar: "AltArrowRightIcon", weight: "linear", category: "navigation", label: "向右／收合箭頭", source: "supergrid" },
  chevronDown: { solar: "AltArrowDownIcon", weight: "linear", category: "navigation", label: "向下／展開箭頭", source: "supergrid" },
  chevronLeft: { solar: "AltArrowLeftIcon", weight: "linear", category: "navigation", label: "向左箭頭", source: "supergrid" },
  chevronUp: { solar: "AltArrowUpIcon", weight: "linear", category: "navigation", label: "向上箭頭", source: "kit" },
  command: { solar: "CommandIcon", weight: "linear", category: "navigation", label: "指令面板", source: "kit" },
  overview: { solar: "Widget2Icon", weight: "linear", category: "navigation", label: "總覽／儀表板", source: "supergrid" },
  toolbox: { solar: "ToolboxIcon", weight: "linear", category: "navigation", label: "工具箱", source: "supergrid" },
  calendarPage: { solar: "CalendarIcon", weight: "linear", category: "navigation", label: "日曆頁", source: "supergrid" },

  // ── 實體與資源（entity）──
  department: { solar: "BuildingsIcon", weight: "linear", category: "entity", label: "部門／組織", source: "supergrid" },
  manufacturer: { solar: "BuildingsIcon", weight: "linear", category: "entity", label: "製造商／供應商", source: "kivo" },
  component: { solar: "CpuIcon", weight: "linear", category: "entity", label: "電子元件（KiCad）", source: "supergrid" },
  model3d: { solar: "BoxIcon", weight: "linear", category: "entity", label: "3D 模型", source: "supergrid" },
  box: { solar: "BoxIcon", weight: "linear", category: "entity", label: "包裝／料盒", source: "kivo" },
  inventory: { solar: "BoxIcon", weight: "linear", category: "entity", label: "庫存", source: "kivo" },
  archive: { solar: "BoxIcon", weight: "linear", category: "entity", label: "封存", source: "kivo" },
  project: { solar: "FolderIcon", weight: "linear", category: "entity", label: "專案／資料夾", source: "supergrid" },
  category: { solar: "FolderIcon", weight: "linear", category: "entity", label: "分類", source: "kivo" },
  folderAdd: { solar: "FolderPlusIcon", weight: "linear", category: "entity", label: "新增資料夾", source: "kit" },
  folderOpen: { solar: "FolderOpenIcon", weight: "linear", category: "entity", label: "展開資料夾", source: "kit" },
  location: { solar: "FolderTreeIcon", weight: "linear", category: "entity", label: "儲位／階層位置", source: "kivo" },
  kb: { solar: "BookIcon", weight: "linear", category: "entity", label: "知識庫", source: "supergrid" },
  page: { solar: "DocumentTextIcon", weight: "linear", category: "entity", label: "文件／知識庫頁面", source: "supergrid" },
  file: { solar: "FileIcon", weight: "linear", category: "entity", label: "檔案", source: "kit" },
  fileAdd: { solar: "DocumentAddIcon", weight: "linear", category: "entity", label: "新增檔案", source: "kit" },
  database: { solar: "DatabaseIcon", weight: "linear", category: "entity", label: "資料庫", source: "supergrid" },
  members: { solar: "UsersGroupRoundedIcon", weight: "linear", category: "entity", label: "成員與角色", source: "supergrid" },
  server: { solar: "ServerIcon", weight: "linear", category: "entity", label: "伺服器狀態", source: "supergrid" },
  ai: { solar: "BotIcon", weight: "linear", category: "entity", label: "AI 助理／存取", source: "supergrid" },
  sparkle: { solar: "StarsMinimalisticIcon", weight: "linear", category: "entity", label: "AI 生成／智慧推薦", source: "kit" },
  integrations: { solar: "PlugIcon", weight: "linear", category: "entity", label: "外部整合", source: "supergrid" },
  eda: { solar: "PlugCircleIcon", weight: "linear", category: "entity", label: "EDA 整合／連接器", source: "kivo" },
  invitations: { solar: "MailboxIcon", weight: "linear", category: "entity", label: "邀請", source: "supergrid" },
  account: { solar: "UserCircleIcon", weight: "linear", category: "entity", label: "帳號設定", source: "supergrid" },
  userAdd: { solar: "UserPlusRoundedIcon", weight: "linear", category: "entity", label: "新增成員", source: "kit" },
  userCheck: { solar: "UserCheckRoundedIcon", weight: "linear", category: "entity", label: "已驗證成員", source: "kit" },
  userBlock: { solar: "UserBlockRoundedIcon", weight: "linear", category: "entity", label: "停用成員", source: "kit" },
  task: { solar: "ChecklistIcon", weight: "linear", category: "entity", label: "任務／待辦", source: "supergrid" },
  note: { solar: "StickerSquareIcon", weight: "linear", category: "entity", label: "便利貼／隨手記事", source: "supergrid" },
  audit: { solar: "ClockCircleIcon", weight: "linear", category: "entity", label: "稽核紀錄", source: "kivo" },
  favorite: { solar: "StarIcon", weight: "linear", category: "entity", label: "加入最愛（未選）", source: "supergrid" },
  unfavorite: { solar: "StarIcon", weight: "bold", category: "entity", label: "取消最愛（已選）", source: "supergrid" },
  bookmark: { solar: "BookmarkIcon", weight: "linear", category: "entity", label: "書籤（未選）", source: "kit" },
  bookmarkFilled: { solar: "BookmarkIcon", weight: "bold", category: "entity", label: "書籤（已選）", source: "kit" },
  heart: { solar: "HeartIcon", weight: "linear", category: "entity", label: "喜歡（未選）", source: "kit" },
  heartFilled: { solar: "HeartIcon", weight: "bold", category: "entity", label: "喜歡（已選）", source: "kit" },
  like: { solar: "LikeIcon", weight: "linear", category: "entity", label: "讚", source: "kit" },
  dislike: { solar: "DislikeIcon", weight: "linear", category: "entity", label: "倒讚", source: "kit" },
  notification: { solar: "BellIcon", weight: "linear", category: "entity", label: "通知", source: "kit" },
  notificationOff: { solar: "BellOffIcon", weight: "linear", category: "entity", label: "靜音通知", source: "kit" },
  comment: { solar: "ChatRoundLineIcon", weight: "linear", category: "entity", label: "留言／討論", source: "kit" },
  tag: { solar: "TagIcon", weight: "linear", category: "entity", label: "標籤", source: "kit" },
  key: { solar: "KeyIcon", weight: "linear", category: "entity", label: "金鑰／權限憑證", source: "kit" },
  shield: { solar: "ShieldIcon", weight: "linear", category: "entity", label: "安全性", source: "kit" },
  shieldCheck: { solar: "ShieldCheckIcon", weight: "linear", category: "entity", label: "安全驗證通過", source: "kit" },
  image: { solar: "GalleryMinimalisticIcon", weight: "linear", category: "entity", label: "圖片", source: "supergrid" },
  addImage: { solar: "GalleryAddIcon", weight: "linear", category: "entity", label: "新增圖片", source: "supergrid" },
  attachment: { solar: "PaperclipIcon", weight: "linear", category: "entity", label: "附件", source: "supergrid" },
  gitBranch: { solar: "GitBranchIcon", weight: "linear", category: "entity", label: "Git 分支", source: "kit" },
  gitCommit: { solar: "GitCommitIcon", weight: "linear", category: "entity", label: "Git 提交", source: "kit" },
  gitMerge: { solar: "GitMergeIcon", weight: "linear", category: "entity", label: "Git 合併", source: "kit" },
  gitDiff: { solar: "GitDiffIcon", weight: "linear", category: "entity", label: "Git 差異", source: "kit" },
  terminal: { solar: "CodeSquareIcon", weight: "linear", category: "entity", label: "終端機／CLI", source: "kit" },
  bug: { solar: "BugIcon", weight: "linear", category: "entity", label: "缺陷／Bug", source: "kit" },
  wrench: { solar: "WrenchIcon", weight: "linear", category: "entity", label: "維護／工具", source: "kit" },

  // ── 檢視與圖表（view）──
  viewTable: { solar: "TableIcon", weight: "linear", category: "view", label: "表格檢視", source: "supergrid" },
  viewBoard: { solar: "KanbanIcon", weight: "linear", category: "view", label: "看板檢視", source: "supergrid" },
  viewList: { solar: "ListIcon", weight: "linear", category: "view", label: "清單檢視", source: "supergrid" },
  viewGallery: { solar: "GalleryIcon", weight: "linear", category: "view", label: "圖庫檢視", source: "supergrid" },
  viewCalendar: { solar: "CalendarIcon", weight: "linear", category: "view", label: "日曆檢視", source: "supergrid" },
  viewTimeline: { solar: "ChartGanttIcon", weight: "linear", category: "view", label: "時間軸檢視", source: "supergrid" },
  viewForm: { solar: "ClipboardListIcon", weight: "linear", category: "view", label: "表單檢視", source: "supergrid" },
  viewChart: { solar: "PieChartIcon", weight: "linear", category: "view", label: "圓餅圖／統計檢視", source: "supergrid" },
  chartBar: { solar: "Chart2Icon", weight: "linear", category: "view", label: "長條圖", source: "kit" },
  trendUp: { solar: "GraphUpIcon", weight: "linear", category: "view", label: "上升趨勢", source: "kit" },
  trendDown: { solar: "GraphDownIcon", weight: "linear", category: "view", label: "下降趨勢", source: "kit" },

  // ── 裝置與連線（device）──
  phone: { solar: "SmartphoneIcon", weight: "linear", category: "device", label: "手機", source: "supergrid" },
  tablet: { solar: "TabletIcon", weight: "linear", category: "device", label: "平板", source: "supergrid" },
  desktop: { solar: "MonitorIcon", weight: "linear", category: "device", label: "電腦", source: "supergrid" },
  keyboard: { solar: "KeyboardIcon", weight: "linear", category: "device", label: "鍵盤／快捷鍵", source: "kit" },
  usb: { solar: "UsbIcon", weight: "linear", category: "device", label: "USB 裝置", source: "kit" },
  wifi: { solar: "WiFiIcon", weight: "linear", category: "device", label: "Wi-Fi 連線", source: "kit" },
  bluetooth: { solar: "BluetoothIcon", weight: "linear", category: "device", label: "藍牙", source: "kit" },
  cloud: { solar: "CloudIcon", weight: "linear", category: "device", label: "雲端", source: "kit" },
  cloudUpload: { solar: "CloudUploadIcon", weight: "linear", category: "device", label: "上傳至雲端", source: "kit" },
  cloudDownload: { solar: "CloudDownloadIcon", weight: "linear", category: "device", label: "從雲端下載", source: "kit" },
  globe: { solar: "GlobalIcon", weight: "linear", category: "device", label: "語言／全球／公開", source: "kit" },
  mapPin: { solar: "MapPointIcon", weight: "linear", category: "device", label: "地點／座標", source: "kit" },

  // ── 狀態與同步（status）──
  ok: { solar: "CheckCircleIcon", weight: "linear", category: "status", label: "成功／正常", source: "supergrid" },
  fail: { solar: "CloseCircleIcon", weight: "linear", category: "status", label: "失敗／錯誤", source: "supergrid" },
  idle: { solar: "CircleDashedIcon", weight: "linear", category: "status", label: "待機／未開始", source: "supergrid" },
  warning: { solar: "DangerTriangleIcon", weight: "linear", category: "status", label: "警告", source: "supergrid" },
  offline: { solar: "WiFiOffIcon", weight: "linear", category: "status", label: "離線", source: "supergrid" },
  info: { solar: "InfoCircleIcon", weight: "linear", category: "status", label: "資訊提示", source: "supergrid" },
  syncOk: { solar: "CheckCircleIcon", weight: "linear", category: "status", label: "同步完成", source: "supergrid" },
  syncPending: { solar: "ClockCircleIcon", weight: "linear", category: "status", label: "待同步", source: "supergrid" },
  syncFailed: { solar: "DangerCircleIcon", weight: "linear", category: "status", label: "同步失敗", source: "supergrid" },
  shieldWarning: { solar: "ShieldWarningIcon", weight: "linear", category: "status", label: "安全警告／ESD 防護", source: "kivo" },
  forbidden: { solar: "ForbiddenCircleIcon", weight: "linear", category: "status", label: "禁止／無權限", source: "kit" },

  // ── 外部整合（integration）──
  slack: { solar: "PlugCircleIcon", weight: "linear", category: "integration", label: "Slack 整合", source: "supergrid" },
  discord: { solar: "ChatRoundDotsIcon", weight: "linear", category: "integration", label: "Discord 整合", source: "supergrid" },
  zulip: { solar: "SendSquareIcon", weight: "linear", category: "integration", label: "Zulip 整合", source: "supergrid" },

  // ── 編輯器（editor）──
  bold: { solar: "TextBoldIcon", weight: "linear", category: "editor", label: "粗體", source: "supergrid" },
  italic: { solar: "TextItalicIcon", weight: "linear", category: "editor", label: "斜體", source: "supergrid" },
  underline: { solar: "TextUnderlineIcon", weight: "linear", category: "editor", label: "底線", source: "supergrid" },
  strike: { solar: "TextCrossIcon", weight: "linear", category: "editor", label: "刪除線", source: "supergrid" },
  highlight: { solar: "HighlighterIcon", weight: "linear", category: "editor", label: "螢光標示", source: "supergrid" },
  turnInto: { solar: "RoundTransferHorizontalIcon", weight: "linear", category: "editor", label: "轉換區塊類型", source: "supergrid" },
  outline: { solar: "TextAlignLeftIcon", weight: "linear", category: "editor", label: "文件目錄／大綱", source: "supergrid" },
  code: { solar: "CodeIcon", weight: "linear", category: "editor", label: "程式碼", source: "supergrid" },
  h1: { solar: "TextHeadingIcon", weight: "linear", category: "editor", label: "標題 1", source: "supergrid" },
  h2: { solar: "TextHeadingIcon", weight: "linear", category: "editor", label: "標題 2", source: "supergrid" },
  h3: { solar: "TextHeadingIcon", weight: "linear", category: "editor", label: "標題 3", source: "supergrid" },
  h4: { solar: "TextHeadingIcon", weight: "linear", category: "editor", label: "標題 4", source: "supergrid" },
  bulletList: { solar: "ListUnorderedIcon", weight: "linear", category: "editor", label: "項目符號清單", source: "supergrid" },
  orderedList: { solar: "ListOrderedIcon", weight: "linear", category: "editor", label: "編號清單", source: "supergrid" },
  quote: { solar: "QuoteIcon", weight: "linear", category: "editor", label: "引言", source: "supergrid" },
  divider: { solar: "MinusIcon", weight: "linear", category: "editor", label: "分隔線", source: "supergrid" },
  callout: { solar: "LightbulbIcon", weight: "linear", category: "editor", label: "提示框／靈感", source: "supergrid" },
  tree: { solar: "FolderTreeIcon", weight: "linear", category: "editor", label: "子頁面樹", source: "supergrid" },
  tableBlock: { solar: "TableIcon", weight: "linear", category: "editor", label: "表格區塊", source: "supergrid" },
  mention: { solar: "MentionCircleIcon", weight: "linear", category: "editor", label: "提及（@）", source: "supergrid" },
  text: { solar: "TextFieldIcon", weight: "linear", category: "editor", label: "純文字", source: "supergrid" },

  // ── 資料庫屬性與時間（property）──
  calendar: { solar: "CalendarIcon", weight: "linear", category: "property", label: "日期", source: "supergrid" },
  calendarAdd: { solar: "CalendarAddIcon", weight: "linear", category: "property", label: "新增行程／排程", source: "kit" },
  time: { solar: "ClockCircleIcon", weight: "linear", category: "property", label: "時間", source: "supergrid" },
  alarm: { solar: "AlarmIcon", weight: "linear", category: "property", label: "提醒／鬧鐘", source: "kit" },
  hourglass: { solar: "HourglassIcon", weight: "linear", category: "property", label: "等待中／逾時", source: "kit" },
  stopwatch: { solar: "StopwatchIcon", weight: "linear", category: "property", label: "計時／耗時", source: "kit" },
  number: { solar: "HashtagIcon", weight: "linear", category: "property", label: "數字", source: "supergrid" },
  rating: { solar: "StarIcon", weight: "linear", category: "property", label: "評分", source: "supergrid" },
  checkbox: { solar: "CheckSquareIcon", weight: "linear", category: "property", label: "核取方塊", source: "supergrid" },
  multiSelect: { solar: "ChecklistMinimalisticIcon", weight: "linear", category: "property", label: "多選", source: "supergrid" },
  status: { solar: "RecordCircleIcon", weight: "linear", category: "property", label: "狀態", source: "supergrid" },
  milestone: { solar: "FlagIcon", weight: "linear", category: "property", label: "里程碑", source: "supergrid" },
  person: { solar: "UserIcon", weight: "linear", category: "property", label: "負責人／人員", source: "supergrid" },
  editor: { solar: "UserPenIcon", weight: "linear", category: "property", label: "編輯者", source: "supergrid" },
  propId: { solar: "FingerprintIcon", weight: "linear", category: "property", label: "唯一識別碼（ID）", source: "supergrid" },
  propPhone: { solar: "PhoneIcon", weight: "linear", category: "property", label: "電話", source: "supergrid" },
  rollup: { solar: "CalculatorMinimalisticIcon", weight: "linear", category: "property", label: "彙總（Rollup）", source: "supergrid" },
  formula: { solar: "BracesIcon", weight: "linear", category: "property", label: "公式（Formula）", source: "supergrid" },
  button: { solar: "CursorClickIcon", weight: "linear", category: "property", label: "動作按鈕", source: "supergrid" },

  // ── 工程與硬體計算（hardware，來自 KIVO）──
  ruler: { solar: "RulerIcon", weight: "linear", category: "hardware", label: "尺寸／線寬量測", source: "kivo" },
  pulse: { solar: "PulseIcon", weight: "linear", category: "hardware", label: "訊號／波形", source: "kivo" },
  routing: { solar: "RoutingIcon", weight: "linear", category: "hardware", label: "走線／過孔（Via）", source: "kivo" },
  bolt: { solar: "BoltIcon", weight: "linear", category: "hardware", label: "電力／電壓電流", source: "kivo" },
  divide: { solar: "DivideIcon", weight: "linear", category: "hardware", label: "分壓／比例", source: "kivo" },
  layers: { solar: "LayersIcon", weight: "linear", category: "hardware", label: "疊層（PCB 層數）", source: "kivo" },
  magnet: { solar: "MagnetIcon", weight: "linear", category: "hardware", label: "電感／磁場", source: "kivo" },
  thermometer: { solar: "ThermometerIcon", weight: "linear", category: "hardware", label: "溫度／散熱", source: "kivo" },
  battery: { solar: "BatteryFullIcon", weight: "linear", category: "hardware", label: "電池／續航", source: "kivo" },
  radar: { solar: "Radar2Icon", weight: "linear", category: "hardware", label: "射頻／波長", source: "kivo" },
  frame: { solar: "FrameIcon", weight: "linear", category: "hardware", label: "封裝外框／SMD 電阻", source: "kivo" },
  widgetGrid: { solar: "Widget5Icon", weight: "linear", category: "hardware", label: "陣列／SMD 電容", source: "kivo" },

  // ── 媒體控制（media）──
  play: { solar: "PlayIcon", weight: "linear", category: "media", label: "播放／執行", source: "kit" },
  pause: { solar: "PauseIcon", weight: "linear", category: "media", label: "暫停", source: "kit" },
  stop: { solar: "StopIcon", weight: "linear", category: "media", label: "停止", source: "kit" },
  volume: { solar: "VolumeLoudIcon", weight: "linear", category: "media", label: "音量", source: "kit" },
  mute: { solar: "VolumeOffIcon", weight: "linear", category: "media", label: "靜音", source: "kit" },
  mic: { solar: "MicrophoneIcon", weight: "linear", category: "media", label: "麥克風", source: "kit" },
  micOff: { solar: "MicrophoneOffIcon", weight: "linear", category: "media", label: "關閉麥克風", source: "kit" },
  camera: { solar: "CameraIcon", weight: "linear", category: "media", label: "相機／拍照", source: "kit" },
  video: { solar: "VideocameraIcon", weight: "linear", category: "media", label: "錄影／視訊", source: "kit" },

  // ── 商務與帳務（commerce）──
  wallet: { solar: "WalletIcon", weight: "linear", category: "commerce", label: "錢包／帳務", source: "kit" },
  creditCard: { solar: "CardIcon", weight: "linear", category: "commerce", label: "付款／信用卡", source: "kit" },
  cart: { solar: "CartIcon", weight: "linear", category: "commerce", label: "採購清單／購物車", source: "kit" },
  currency: { solar: "DollarMinimalisticIcon", weight: "linear", category: "commerce", label: "金額／幣別", source: "kit" },
  percent: { solar: "PercentIcon", weight: "linear", category: "commerce", label: "百分比／折扣", source: "kit" },
} as const satisfies Record<string, IconSpec>;

export type IconName = keyof typeof ICON_REGISTRY;

/**
 * 舊有或跨專案別名 → 規範主鍵（以 SuperGrid 命名為準）。
 * 用於統一 KIVO 與既有專案中的同義鍵名，避免同一語意維護多份名稱。
 */
export const ICON_ALIASES: Readonly<Record<string, IconName>> = {
  // KIVO 既有同義鍵 → SuperGrid 規範主鍵
  trash: "remove",
  eyeOff: "hide",
  eye: "show",
  maximize: "expandView",
  document: "page",
  clock: "time",
  // KIVO 屬性前綴鍵 → 規範屬性主鍵
  propTitle: "page",
  propText: "text",
  propNumber: "number",
  propSelect: "chevronDown",
  propMulti: "multiSelect",
  propStatus: "status",
  propDate: "calendar",
  propPerson: "person",
  propCheckbox: "checkbox",
  propUrl: "link",
  propEmail: "inbox",
  propFiles: "attachment",
  propRelation: "external",
  propRollup: "rollup",
  propFormula: "formula",
  // KIVO 工程計算器前綴鍵 → 規範硬體／通用主鍵
  calcRuler: "ruler",
  calcPulse: "pulse",
  calcVia: "routing",
  calcBolt: "bolt",
  calcDivide: "divide",
  calcBulb: "callout",
  calcSmdR: "frame",
  calcSmdC: "widgetGrid",
  calcShield: "shieldWarning",
  calcBattery: "battery",
  calcLayers: "layers",
  calcMagnet: "magnet",
  calcTemp: "thermometer",
  calcHash: "number",
  calcWire: "integrations",
  calcWave: "radar",
};

/** 將別名或規範鍵解析為標準 IconName（未知鍵回傳 undefined）。 */
export function resolveCanonicalIconName(name: string): IconName | undefined {
  if (name in ICON_REGISTRY) return name as IconName;
  return ICON_ALIASES[name];
}

/** 資料庫檢視類型 → 規範圖示鍵。 */
export const VIEW_ICON_MAP = {
  table: "viewTable",
  board: "viewBoard",
  list: "viewList",
  gallery: "viewGallery",
  calendar: "viewCalendar",
  timeline: "viewTimeline",
  form: "viewForm",
  chart: "viewChart",
} as const satisfies Record<string, IconName>;

export function resolveViewIconName(type: string): IconName {
  return (VIEW_ICON_MAP as Record<string, IconName>)[type] ?? "viewTable";
}

/** 裝置類型 → 規範圖示鍵。 */
export const DEVICE_ICON_MAP = {
  phone: "phone",
  tablet: "tablet",
  desktop: "desktop",
} as const satisfies Record<string, IconName>;

export function resolveDeviceIconName(type: string): IconName {
  return (DEVICE_ICON_MAP as Record<string, IconName>)[type] ?? "desktop";
}

/** 外部通知整合提供者 → 規範圖示鍵。 */
export const PROVIDER_ICON_MAP = {
  slack: "slack",
  discord: "discord",
  zulip: "zulip",
} as const satisfies Record<string, IconName>;

export function resolveProviderIconName(provider: string): IconName {
  return (PROVIDER_ICON_MAP as Record<string, IconName>)[provider] ?? "slack";
}
