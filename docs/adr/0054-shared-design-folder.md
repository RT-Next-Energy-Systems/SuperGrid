# ADR 0054：SuperGrid 與 KiVo 共用設計資料夾

- 狀態：已被 [ADR 0055](./0055-rtnexen-ui-kit.md) 取代
- 日期：2026-12-06
- 相關 issue：#77、#78
- 部分取代：[ADR 0044](./0044-ux-engineering-guidelines.md) 決策 1（`DESIGN.md` 放在根目錄、`ux-guidelines` 放在 `.claude/rules/`）
- 規範全文：[docs/design-system/README.md](../design-system/README.md)

## 背景

KiVo 要沿用 SuperGrid 的介面規範與元件。#77 已把規範集中到 `docs/design-system/`，但仍有三個問題：

1. 速查（根目錄 `DESIGN.md`）與互動規範（`.claude/rules/ux-guidelines.md`）不在資料夾內，KiVo 只複製資料夾會缺這兩份。
2. 資料夾內有相對連結指到資料夾外（ADR、根目錄文件），複製到 KiVo 後是壞連結。
3. 沒有規定誰能改、怎麼同步。兩邊各自修改複本，很快就會變成兩套規範。

## 決策

1. **`docs/design-system/` 是 SuperGrid 與 KiVo 共用規範與元件程式碼的唯一來源**，只在 SuperGrid 修改，隨 SuperGrid 的 tag 發布。
2. 根目錄 `DESIGN.md` 搬進資料夾，改名為 `quick-reference.md`（Windows 與 macOS 不分大小寫，`DESIGN.md` 會和 `design.md` 衝突）；`.claude/rules/ux-guidelines.md` 搬進資料夾，由 `CLAUDE.md` 以 `@docs/design-system/ux-guidelines.md` 匯入，Claude Code 仍會自動讀到。
3. 資料夾自成一體：內部只用相對連結；指向資料夾外一律用 GitHub 完整網址。`apps/web/src/shared-folder-guard.test.ts` 檢查。
4. KiVo 用資料夾內的 `sync.mjs`（只依賴 Node 與 git）把指定 tag 的資料夾整個複製到 KiVo 的 `shared/supergrid/`，寫入版本與雜湊清單；`--verify` 偵測複本被改過。
5. KiVo 的特殊需求寫在共用資料夾外的補充文件（`docs/design-kivo/`），逐條標明補充共用文件的哪一節、是新增還是取代。

## 後果

### 正面

- 兩個專案的規範有單一來源與明確版本；KiVo 可以用 `--verify` 在測試或 CI 擋下對複本的直接修改。
- KiVo 的差異集中在補充文件，容易看出兩邊哪裡不同。

### 負面與風險

- KiVo 需要能讀 SuperGrid repo（目前是私有 repo）的 git 權限才能同步。
- 文件裡的 `apps/web/src/...` 是 SuperGrid 的實作位置，KiVo 要自行對照；這是刻意保留的（給參考寫法），不是要 KiVo 建同名路徑。
- 共用規範的修改要等 SuperGrid 發版，KiVo 不能當天自行改；急件可先寫補充文件（取代），SuperGrid 發版後刪掉。
