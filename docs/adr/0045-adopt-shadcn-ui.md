# 0045. 全站基礎元件改用 shadcn/ui

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/26 |
| 決策者 | 郭又寧 |
| 相關決策 | 取代 ADR 0035 中「元件是自家實作」的部分（「同一種能力只有一套」的原則不變，那一套現在是 shadcn/ui）；取代 ADR 0043 中對話框與抽屜使用原生 `<dialog>` 的部分（開合種類與時間不變）；補充 ADR 0014（Circle）、0044；取代 ADR 0044 第 2 點「只參考、不引入」 |

## 背景

維護者的規範要求「優先複用 shadcn/ui 與 shadcn-admin 的元件」。ADR 0044 當時的判斷是專案的 token 已是 shadcn 命名、元件是自家實作，不引入套件。維護者在 2026/11/26 明確選擇「全面改用 shadcn/ui」，並接受相依與體積的增加。

## 決策

1. **引入 shadcn/ui**（`components.json`、`@/` 別名、`lib/utils.ts` 的 `cn()`）：元件原始碼由 `npx shadcn@latest add` 複製到 `apps/web/src/components/ui/`，底層是 Radix（`radix-ui`）、`cmdk`、`sonner`。授權與來源見 THIRD_PARTY_NOTICES.md。
2. **`components/ui/` 是 shadcn 的原始碼，只做規範要求的改動**：動畫類別（`animate-in`、`zoom-in-95`…）換成 `data-motion`；圖示走 `glyphs.ts`（`G.close`…）；`ring-[3px]`、`bg-black/50`、`text-white` 換成 token；骨架不做脈動（motion.md）；新增 `inputClassName`／`textareaClassName` 匯出供原生欄位共用。
3. **`components/app/` 的共用元件改建在 shadcn 之上，對外介面不變**（幾百處呼叫端不必改）：

| 共用元件 | shadcn／Radix |
|---|---|
| `button.*`（`styles.ts`） | `buttonVariants`（primary→default、secondary→outline、ghost→ghost；danger 是 outline 加危險色） |
| `input`、`textarea`、`<Input>`、`<Textarea>` | `Input`、`Textarea`（56 處原生欄位已換成元件） |
| `Select` | `NativeSelect`（保留手機的原生選單） |
| `Switch`、勾選框 | `Switch`、`Checkbox`（Radix；原生 checkbox 已全部換掉） |
| `ConfirmDialog` | `AlertDialog`（手機是貼底面板） |
| `Drawer` | `Sheet`（Radix Dialog，右側） |
| `Popover` | `Popover`（Radix，錨點用 `virtualRef`）；手機是 `Sheet` 底部面板 |
| `CommandPalette` | `Command`（cmdk）放在 `Dialog` 裡；搜尋由後端過濾，關閉 cmdk 內建過濾 |
| `Toaster`、`showToast` | `Sonner`；`showToast` 的呼叫方式不變 |
| `Segmented` | `ToggleGroup`（單選） |
| `Tabs`（按鈕模式） | `Tabs`（Radix）；連結模式（路由切換）仍是 nav 加連結，shadcn 的 Tabs 不做路由 |
| `Pager` | `Pagination`（上一頁、下一頁是真的連結） |
| `Badge`、`Progress`、`Skeleton`、`Field` 的標籤 | `Badge`、`Progress`、`Skeleton`、`Label` |

4. **沒有換的**，與理由：`Shell`／`SideNav`／`PageSidebar`（shadcn 的 Sidebar 沒有本專案的 52px 圖示欄、手指拖曳與釘選行為）；`Reveal`／`CollapsibleCard`（高度補間用 CSS grid，已有規範與測試）；`SuggestionPanel`、編輯器浮動工具列（跟著游標或選取範圍，不是錨點浮層）；連結模式的 `Tabs`；`LineChart`（純 SVG，design.md 第 12 節）。
5. **規範的調整**：
   - 開合：`<dialog>` 全部移除，`useDialogPresence`、`dialogCancel`、`closeOnBackdrop` 刪除；Radix 的元素帶 `data-state="open|closed"`，`index.css` 的 `[data-motion]` 規則照舊驅動動畫，Radix 的 Presence 會等 CSS 動畫結束才卸載。`sheet` 種類除了確認視窗，也用於手機的 `Popover`。
   - 提示：由 Sonner 自己的動畫（滑入）取代 `toast` 的「只淡入淡出」；時間與停留（5 秒、失敗不消失）、位置（避開 `--bottom-nav-h`）不變。
   - 觸控：Radix 的 `role="switch"`／`role="checkbox"` 很小，點擊區用偽元素向外延伸到 44px（`index.css`），不被全域的 `min-height` 規則撐大。
   - 點外面關閉：`AlertDialog` 不會因點遮罩而關閉（Radix 的 alertdialog 語意：必須明確選擇）；其他由 Radix 處理。
   - 浮層定位：Popover 改由 Radix（floating-ui）定位，`collisionPadding` 讓出視窗控制列與螢幕鍵盤（mobile-tablet.md M5）；「/」指令與「@」提及仍用 `placeFloating()`。
6. **自動檢查**：`ui-guard.test.ts` 檢查基礎元件來自 `components/ui`；`design-token-guard`、`motion-guard`、`overlay-guard`、`responsive-guard` 同樣掃描 `components/ui/`，所以 shadcn 的原始碼也要符合 token、動態與觸控規範。

## 後果

- 前端相依新增 `radix-ui`、`cmdk`、`sonner`、`class-variance-authority`、`clsx`、`tailwind-merge`；NFR-6（Pi 5 4GB）的影響只在瀏覽器端：前端建置的體積增加。遷移後的實測：主要入口 `index-*.js` 547.55 kB（gzip 161.11 kB）；遷移前沒有量過基準，所以差額未知，之後以這個數字為基準追蹤。API 與伺服器記憶體不受影響。
- 之後新增元件用 `npx shadcn@latest add <name>`，再依第 2 點調整。
- 原生 `<dialog>` 的退場動畫、Esc 與焦點管理改由 Radix 負責。

## 考慮過的替代方案

- **只換 a11y 原語件（Switch、Checkbox、Tabs）：** 維護者選了全面改用。
- **維持自家元件、只對照 shadcn：** 不符合維護者「完全使用 shadcn/ui 元件」的要求。
- **直接用 shadcn 的 Sidebar：** 會失去 52px 圖示欄、平板手指拖曳、釘選與手機抽屜，這些是 ADR 0016、0027、0028 的決策。
