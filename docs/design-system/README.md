# SuperGrid × KiVo 共用設計資料夾

SuperGrid 與 KiVo 共用的介面規範與可複製的元件程式碼，全部在這個資料夾。決策見 [ADR 0054](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0054-shared-design-folder.md)。

## 共用規則

1. **來源只有一個：SuperGrid 的 `docs/design-system/`。** 新增或修改規範、元件，只在 SuperGrid 做，隨 SuperGrid 的版本（git tag）發布。
2. **KiVo 原封不動複製**，用本資料夾的 `sync.mjs` 同步到 KiVo 的 `shared/supergrid/`，不手改任何檔案。`node shared/supergrid/sync.mjs --verify` 會檢查內容與同步的版本是否完全相同。
3. **KiVo 只在有特殊需求的地方寫補充文件**，放在共用資料夾外（KiVo 的 `docs/design-kivo/`），規則見下方「KiVo 的補充文件」。補充文件不重抄共用內容，只寫差異。
4. **KiVo 覺得共用規範有錯或不夠用**：在 SuperGrid 開 issue（或請 SuperGrid 改），發布新版本後 KiVo 再同步；不要先在 KiVo 的複本上改。
5. 本資料夾自成一體：資料夾內只用相對連結互相連結；指向 SuperGrid 其他文件（ADR、需求）一律用 GitHub 完整網址。SuperGrid 的 `shared-folder-guard.test.ts` 會檢查。
6. 文中的 `apps/web/src/...` 路徑是 **SuperGrid 的實作位置**，給 KiVo 參考寫法用；KiVo 在自己的專案找對應的位置，不必建立同名路徑。

## 讀的順序

| 順序 | 檔案 | 內容 |
|---|---|---|
| 1 | [`quick-reference.md`](quick-reference.md) | 設計速查：token、色彩、字級、元件對照（動手前先讀） |
| 2 | [`ux-guidelines.md`](ux-guidelines.md) | 互動與狀態規範：44px 觸控、手機底部面板、載入／空白／錯誤／離線、清單分頁 |
| 3 | [`design.md`](design.md) | 總綱：設計原則、token、版面、元件規則、專屬元件規格、文案、無障礙 |
| 4 | [`component-sizing.md`](component-sizing.md) | 元件尺寸階層（L／M／S／XS）與點擊區 |
| 5 | [`motion.md`](motion.md) | 展開、收合、開啟、關閉的動畫分類與時間 |
| 6 | [`display-modes.md`](display-modes.md) | 電腦、平板、手機三種顯示模式；第 9 節是手機與平板的元件排列 |
| 7 | [`mobile-tablet.md`](mobile-tablet.md) | 手機與平板細節：觸控、鍵盤、安全區、摺疊裝置 |
| 8 | [`ui-kit/`](ui-kit/README.md) | **可直接複製的程式碼**：`supergrid-ui.css`、`SuperGridUI.tsx`、預覽頁，以及[版面、摺疊、按鈕排列](ui-kit/patterns.md) |
| — | [`sync.mjs`](sync.mjs) | 同步與檢查腳本（KiVo 使用；只依賴 Node 與 git） |

## KiVo 的使用方式

```bash
# 第一次（在 KiVo 的 repo 根目錄；需要能讀 SuperGrid repo 的 git 權限）
git clone --depth 1 --branch <tag> --filter=blob:none --sparse https://github.com/RT-Next-Energy-Systems/SuperGrid.git .sg-tmp
git -C .sg-tmp sparse-checkout set docs/design-system
node .sg-tmp/docs/design-system/sync.mjs <tag> --to shared/supergrid --init
rm -rf .sg-tmp

# 之後更新到新版本
node shared/supergrid/sync.mjs <新 tag>

# 檢查有沒有人改過複本（可放進 KiVo 的測試或 CI）
node shared/supergrid/sync.mjs --verify
```

同步會整個取代 `shared/supergrid/`，並寫入 `.supergrid-version`（tag 與 commit）和 `.supergrid-manifest.json`（每個檔案的雜湊）。

## KiVo 的補充文件

- 位置：KiVo 的 `docs/design-kivo/`（不在 `shared/supergrid/` 裡）。
- 命名：對應哪一份共用文件就用同一個檔名，例如 `display-modes.md` 的補充寫在 `docs/design-kivo/display-modes.md`；沒有對應的新主題用新檔名。
- 每一條補充寫明它補的是共用文件的哪一節，以及是「新增」還是「取代」：

  ```markdown
  ## 補充 display-modes.md 第 9.1 節（取代：KiVo 的表格在手機一律轉卡片）
  ```

- 優先順序：補充文件明確寫「取代」的那一條以補充為準；其餘一律以共用資料夾為準。
- 共用資料夾更新後，KiVo 檢查補充文件引用的章節是否還存在、是否已被共用版本涵蓋（涵蓋了就刪掉補充）。

## SuperGrid 端的維護

- 規範與元件庫的修改只改這個資料夾；token 值與主程式 `apps/web/src/index.css` 一致，改主程式時同步改 `ui-kit/supergrid-ui.css`。
- 自動檢查會讀這裡的文件（`motion-guard.test.ts` 讀 `motion.md`、`responsive-guard.test.ts` 對應 `display-modes.md` 第 6 節），搬動或改名要同步改測試。
- 不要放進只對 SuperGrid 有意義、且會讓 KiVo 誤用的內容（例如 SuperGrid 的部署、資料表）；那些留在 `docs/` 其他地方。
- 檔名不要只差大小寫（Windows 與 macOS 預設不分大小寫）。
