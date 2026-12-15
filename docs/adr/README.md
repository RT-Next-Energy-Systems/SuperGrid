# 架構決策紀錄（ADR）

每份 ADR 記錄一個重大技術決策：當時的背景、做了什麼決定，以及決定帶來的後果。已採納的 ADR 不修改內容；要改變決策時，新增一份 ADR，並把舊的狀態改為「已取代」。

## 索引

| 編號 | 標題 | 狀態 |
|---|---|---|
| [0001](./0001-docker-on-raspberry-pi.md) | 以 Docker 部署在 Raspberry Pi 5，對外經 Cloudflare Tunnel | 已採納 |
| [0002](./0002-github-issues-as-task-source.md) | 電路與程式任務以 GitHub Issues 為來源 | 已採納 |
| [0003](./0003-realtime-knowledge-base.md) | 知識庫採 Tiptap、Yjs 與 Hocuspocus 即時協作 | 已採納 |
| [0004](./0004-event-driven-integrations.md) | 以事件表驅動所有整合 | 已採納 |
| [0005](./0005-licensing.md) | 授權：可使用 AGPL，自用不營利 | 已採納 |
| [0006](./0006-git-graph-and-kicanvas.md) | Git 樹狀圖與 KiCanvas 版本切換的實作方式 | 已採納 |
| [0007](./0007-ui-direction.md) | UI 方向與前端技術選擇 | 已取代（0014） |
| [0008](./0008-backend-enforced-permissions.md) | 權限在後端強制 | 已採納 |
| [0009](./0009-new-backend-not-based-on-kaneo.md) | 後端全新建立，不以 Kaneo 為底座 | 已採納 |
| [0010](./0010-backend-stack.md) | 後端與專案結構的技術選擇 | 已採納 |
| [0011](./0011-role-and-permission-model.md) | 角色與權限模型：權限鍵決定操作，權重只用於管理，分頁編輯由分組決定 | 已採納 |
| [0012](./0012-drc-erc-from-ci.md) | DRC 與 ERC 結果由 repo 的 CI 產生，SuperGrid 只讀取與顯示 | 已被 0040 取代 |
| [0013](./0013-integration-implementation.md) | 整合的實作方式：自建事件分發器、webhook 推播、最小權限的日曆、協作服務與 API 同行程 | 提議中 |
| [0014](./0014-circle-as-ui-base.md) | 以 Circle 作為介面的視覺與元件基礎 | 已採納 |
| [0015](./0015-notion-style-databases.md) | 知識庫的資料庫：架構、功能與操作對齊 Notion，以頁面為基礎自行實作 | 提議中 |
| [0016](./0016-device-modes.md) | 依裝置類型（手機、平板、電腦）換版型，裝置偵測自建，開源專案只參考結構（規範全文移到 docs/design-system/mobile-tablet.md，0047） | 已採納 |
| [0017](./0017-foldable-devices.md) | 摺疊裝置：用網頁標準直接偵測，不引入現成程式庫（規範全文移到 docs/design-system/mobile-tablet.md 第 7 節，0047） | 已採納 |
| [0018](./0018-zulip-integration.md) | Zulip 整合：REST API 與機器人，不引入 zulip-js | 已採納 |
| [0019](./0019-invitations.md) | 邀請連結：自動給角色，不改變登入限制 | 已採納 |
| [0020](./0020-pi-auto-update.md) | Pi 的自動更新：stable 標籤加每日排程腳本，先備份、失敗換回 | 已採納 |
| [0021](./0021-server-status-glances.md) | 伺服器狀態：以 Glances 為資料來源，加一支 Pi 腳本補 GPU 與降頻資料 | 提議中 |
| [0022](./0022-departments-devices-personal-calendar.md) | 部門由系統設定管理、無資料夾、登入裝置、個人日曆 | 已採納 |
| [0023](./0023-fan-control.md) | 風扇控制：api 寫控制檔，主機上的 root 服務套用 | 已採納 |
| [0024](./0024-pi-update-polling.md) | Pi 的更新改成每 2 分鐘檢查：推 tag 後幾分鐘內上線 | 已採納 |
| [0025](./0025-incremental-calendar-consent.md) | 登入只要基本資料，日曆權限改在個人設定追加授權 | 已採納 |
| [0026](./0026-touch-dismiss-safe-area.md) | 觸控裝置的關閉操作與 PWA 安全區（決定 1、2 的實作已被 0045 的 Radix 取代；安全區仍有效） | 已採納 |
| [0027](./0027-login-devices-and-fixes.md) | 登入裝置以 cookie 辨識並記住、iPhone 底部、深色按鈕、Pi 更新判斷（2026/11/15 補充：只列在線裝置，不留已登出的列） | 已採納 |
| [0028](./0028-transitions.md) | 轉場動畫（進退場與換頁轉場已被 0031 取代；僅指示器、側邊欄手指滑動與減少動態仍有效） | 已採納 |
| [0029](./0029-server-status-workbench.md) | 伺服器狀態改版：分類頁籤與即時圖表、4 檔位風扇曲線、版本與建置狀態（部分取代 0021、0023） | 已採納 |
| [0030](./0030-kb-editor-notion-parity.md) | 知識庫編輯器對齊 Notion：浮動工具列、區塊把手、右側目錄軌 | 已採納 |
| [0031](./0031-motion-restraint.md) | 動態規範：收斂過度動畫（docs/design-system/motion.md；對話框、抽屜、通知、遮罩、側邊欄寬度的部分被 0043 取代） | 已採納 |
| [0032](./0032-kb-page-lock-and-access.md) | 知識庫頁面鎖定與單頁權限：只收緊不放寬、一個權限函式 | 已採納 |
| [0033](./0033-kb-synced-blocks.md) | 知識庫同步區塊：獨立 Yjs 文件，權限看來源頁（取代需求文件的 transclusion 非目標） | 已採納 |
| [0034](./0034-inbox-and-search.md) | 站內收件匣與全站搜尋：輪詢與 pg_trgm，書籤抓取的 SSRF 防護，不新增服務 | 已採納 |
| [0035](./0035-single-ui-per-capability.md) | 同一種能力在全站只有一套 UI：對照表、共用元件與自動檢查 | 已採納 |
| [0036](./0036-kb-import-and-link.md) | 知識庫匯入 Markdown（本機、repo）與連結頁面（雙向同步連到來源頁的協作房間、不同步複製） | 已採納 |
| [0037](./0037-special-projects-and-kicad-library.md) | 特殊專案（一般→特殊單向、設定鎖定）與 KiCad 元件庫專案（KiCanvas 包裝、three.js 與 occt-import-js 的 3D 預覽） | 已採納 |
| [0038](./0038-kiutils-symbol-parsing.md) | KiCad 元件庫符號解析改用 kiutils（Python 子程序，失敗退回自寫解析器） | 已被 0039 取代 |
| [0039](./0039-kicad-library-svg-rendering.md) | KiCad 元件庫：kicadts（MIT）解析，伺服器端把符號與封裝畫成 SVG（取代 KiCanvas 包裝與 kiutils） | 已採納 |
| [0040](./0040-erc-drc-from-rpt.md) | ERC 與 DRC 改讀 repo 內提交的 .rpt 報告，取代 CI | 已採納 |
| [0041](./0041-ai-access.md) | AI 存取：MCP 伺服器、成員的受限分身、三級動作與人工核准（連線方式部分被 0042 取代） | 提議中 |
| [0042](./0042-mcp-oauth-connector.md) | AI 連線改成標準 MCP OAuth：SuperGrid 自己當授權伺服器，跟 Notion、GitHub 連接器同一種方式 | 提議中 |
| [0043](./0043-open-close-by-purpose.md) | 開合規範：依展示目的分類的展開與收合（原地展開、對話框、邊緣面板、側邊欄、專注展開、提示；docs/design-system/motion.md 第 3 節） | 已採納 |
| [0044](./0044-ux-engineering-guidelines.md) | UX 與前端工程規範：DESIGN.md 與 ux-guidelines、token 禁止寫死值、WCAG AA、44px 觸控、手機底部面板、400ms 骨架、重試與離線橫幅、清單分頁 | 已採納 |
| [0045](./0045-adopt-shadcn-ui.md) | 全站基礎元件改用 shadcn/ui（Radix、cmdk、sonner）；共用元件對外介面不變；取代 0035 的自家實作與 0043 的原生 dialog | 已採納 |
| [0046](./0046-component-size-hierarchy.md) | 元件尺寸階層：可見尺寸與 44px 點擊區分開（L／M／S／XS；docs/design-system/component-sizing.md；修訂 0044 第 5 點） | 已採納 |
| [0047](./0047-mobile-tablet-standard.md) | 手機與平板規範整併：依 Apple HIG、Material 3、WCAG 2.2、NN/g 校正，單一文件 docs/design-system/mobile-tablet.md；底部面板把手（整併 0016、0017、0026、0044 的手機規則）；平板導覽的部分由 0048 取代 | 已採納 |
| [0048](./0048-calendar-and-tablet-nav.md) | 日曆頁（參考 big-calendar，MIT）：個人、團隊、專案、任務、Google 分類；平板改用與手機相同的膠囊導覽、搜尋格改工具箱；AI 範圍可在設定頁調整；裁切容器改 overflow: clip | 提議中 |
| [0049](./0049-overview-workspace-hub.md) | 總覽升級為團隊與專案總控台：團隊視角（工作負載、待分派、趨勢與風險）、待我處理、置頂公告、專案釘選／近況／里程碑；首屏只查本地資料庫、日程與環境警示拆成獨立端點；AI 不碰個人與環境資料 | 提議中 |
| [0050](./0050-three-mode-display-standard.md) | 三種顯示模式統一規範（docs/design-system/display-modes.md）：整合電腦、平板（直／橫）、手機的版面、導覽、典型版面與不變條件（D1–D5、M1–M16），統一平板方向真相並深化跨模式 UI/UX | 提議中 |
| [0051](./0051-external-integration-api.md) | 外部自架系統整合 API 架構（`/api/ext/v1`、Service Token、冪等、Webhook 簽章） | 已採納 |
| [0052](./0052-solar-icons-radius-scale.md) | 圖示改用 Solar、圓角與卡片階層 | 提議中 |
| [0053](./0053-resource-policy.md) | 資源政策：記憶體守衛與快取登記、定時壓縮與清理（版本快照、過期資料、垃圾桶 30 天）、新功能檢查清單（docs/operations/resource-policy.md） | 提議中 |
| [0054](./0054-shared-design-folder.md) | SuperGrid 與 KiVo 共用設計資料夾：docs/design-system 為唯一來源、自成一體的連結、sync.mjs 同步與檢查、KiVo 補充文件（部分取代 0044） | 已被 0055 取代 |
| [0055](./0055-rtnexen-ui-kit.md) | 以 RTnexen UI Kit 取代設計規範與元件套件：docs/design-system 逐位元組同步自 kit repo、scripts/ui-kit-sync.mjs 與鎖定檔、測試檢查未被手改（取代 0054） | 提議中 |
| [0056](./0056-notes-templates-member-fields-role-tree.md) | 便利貼（個人與專案）、全平台共用範本庫（`templates.manage`）、成員自訂欄位與集中的鎖定規則（member-policy.ts）、角色上級與組織圖（kit OrgChart） | 提議中 |

## 新增 ADR

1. 複製下方範本，檔名為 `編號-簡短英文標題.md`，編號接續上一份。
2. 狀態只有四種：提議中、已採納、已取代、已廢止。
3. 在本檔的索引加一列。

### 範本

```markdown
# 編號. 標題（說明決定了什麼）

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中 |
| 日期 | YYYY/MM/DD |
| 決策者 | 姓名 |
| 相關需求 | 需求編號 |

## 背景
發生了什麼問題、有哪些限制。

## 決策
我們決定做什麼。

## 後果
### 正面
### 負面與風險

## 考慮過的替代方案
每個方案一行，說明為什麼沒採用。
```
