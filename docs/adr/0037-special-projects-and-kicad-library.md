# 0037. 特殊專案與 KiCad 元件庫專案

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/17 |
| 決策者 | 郭又寧（repo issue #2） |
| 相關需求 | PRJ-11、PRJ-12、ADR 0002、ADR 0005、ADR 0006、ADR 0011 |

## 背景

要能在 SuperGrid 預覽 RTnexen 的 KiCad 元件庫（`RT-Next-Energy-Systems/RTnexen_Kicad_Library`，私有 repo）的符號、封裝與 3D 模型。issue 的規定：使用者先建立一般專案，到專案設定的「特殊專案」按鈕選「KiCad 元件庫」；未來會有更多特殊專案，所以要保留擴充能力；特殊專案的種類只給 AI（程式）新增，人類使用者只能把一般專案改為特殊專案，不能修改特殊專案；只有該 repo 可以使用這個功能，專案裡只有「元件」知識庫子頁面，其餘與一般專案一致。

## 修訂（2026/11/17，同日）

維護者要求兩點，取代下面第 2、4 點的對應部分：（一）特殊專案可以「不啟用」——`POST /projects/:id/convert` 也接受 `kind: "standard"`，把特殊專案切回一般專案（誤切換可還原），不再是單向；切換不刪除任何資料（repo 仍綁定、任務、知識庫、分頁設定原樣保留）。特殊 → 另一種特殊仍不行，要先回到一般。（二）KiCad 元件庫專案的分頁只有「元件庫」與「知識庫」：後端 `tabsFor()` 對特殊專案回傳 `["library","kb"]`（`library` 是虛擬分頁，不進 `project_tabs`），通用、電路、程式、機構不顯示、進度不計；原本知識庫裡內建的「元件」頁面改成獨立的「元件庫」分頁。

維護者再修正（同日）：鎖定只針對**基本資料**（`PATCH /projects/:id`：名稱、描述、負責人、日期、狀態、可見範圍、分頁顯示、封存）；成員、分組、repo、通知規則照常可設定，因此下面第 2、3 點「設定一律 403」「鎖定後 repo 不能再改」只剩基本資料成立。「元件庫」分頁沿用一般專案 repo 分頁的版面（`RepoTab`，檢視為「元件」與「提交記錄」）。

## 決策

1. **專案類型**：`projects.kind`（`standard` 預設、`kicad_library`）。種類登記在程式裡（`projects/kinds.ts` 的 `SPECIAL_KINDS`，每種有它專用的 repo）；新增種類 = 加一個鍵、登記、再加它自己的 route 與介面，不動一般專案的程式。沒有「建立特殊專案」的 API：人類只能用 `POST /projects/:id/convert` 把一般專案轉成特殊專案，且需要專案管理權限（`project.manage` 或負責人）。
2. **單向、鎖定**：轉換不可復原（介面有確認）。特殊專案的**設定**一律 403 `special_project_locked`：基本資料與封存（`PATCH /projects/:id`）、成員、分組、repo 的新增／修改／移除、通知規則；介面隱藏這些區塊，只留說明與「刪除專案」。任務、知識庫、日曆事件與一般專案一致，**刪除專案仍可**（否則誤轉換的專案無法清掉，也不算「修改」設定）。
3. **只有該 repo**：轉換時自動綁定該種類專用的 repo；專案已有其他 repo 就不能轉（`special_project_repo`），該 repo 已被別的專案綁定也不能轉（`repo_taken`，沿用「一個 repo 只屬於一個專案」）。鎖定後 repo 不能再改，所以專案不可能換成別的 repo。
4. **「元件」子頁面**：不新增專案分頁，而是知識庫分頁的第一個內建項目（`?tab=kb&page=components`，頁面 id 都是 UUID，不會撞名），KiCad 元件庫專案預設開它；知識庫其餘頁面與一般專案一致。
5. **資料來源**：沿用 GitHub App 與檔案快取（ADR 0002、0006）：`GitHubService.listFiles／readFileAt`。元件清單由 `.kicad_sym` 解析（`kicad/library.ts`，只找平衡括號與讀 property，不做完整 S-expression 解析）；封裝由符號的 `Footprint` 屬性對應 `*.pretty/*.kicad_mod`；3D 模型由封裝的 `(model …)` 檔名（或符號的 `3D_Model_Hint`）在檔案清單裡找同名檔，WRL 優先。API 只提供檔案清單裡的 `.step/.stp/.wrl`，不接受任意路徑。為了實測與 GitHub Enterprise，新增選填的 `GITHUB_API_URL`。
6. **預覽方式**：符號與封裝用 KiCanvas（ADR 0006），但 KiCanvas 只能開 `.kicad_sch`、`.kicad_pcb`、`.kicad_pro`、`.kicad_wks`，**開不了單獨的 `.kicad_sym` 或 `.kicad_mod`**（console：`unknown file type`，實測）。所以後端把單一符號包成只有一個符號的最小 `.kicad_sch`（`symbolSchematic`），單一封裝包成只有一個封裝的最小 `.kicad_pcb`（`footprintBoard`，同時接受舊的 `(module …)` 格式），紙張依圖形大小設成 `User` 尺寸並置中；前端再附一個空白的圖框（`.kicad_wks`，沒有邊框與標題欄），KiCanvas 才會把圖形放滿畫面。
7. **3D 模型**：`three`（MIT）顯示；`.wrl` 用 three 內建的 `VRMLLoader`，`.step/.stp` 用 `occt-import-js`（LGPL-2.1，WebAssembly，約 7.6 MB）在瀏覽器端轉成網格。兩者都**只在開啟 3D 分頁時動態載入**（NFR-6），wasm 由 Vite 打包成獨立檔案、以 `?url` 取得，只在視角改變時重繪，不跑常駐動畫迴圈。座標：KiCad 的 Z 軸朝上。在伺服器端轉檔（Pi 上跑 OpenCascade）不可行，所以放在瀏覽器。

## 授權（ADR 0005）

| 套件 | 授權 | 用法 |
|---|---|---|
| `three` | MIT | 3D 顯示、`OrbitControls`、`VRMLLoader` |
| `occt-import-js` | LGPL-2.1（Open CASCADE Technology 為 LGPL-2.1 加例外） | 不修改其程式碼；以獨立的 wasm 檔案載入（動態連結），授權文字隨套件（`license.occt-import-js.txt`、`license.occt.txt`）。SuperGrid 自用、不散布修改版 |
| `@types/three` | MIT | 型別（開發用） |

## 後果

### 正面
- 新增特殊專案種類不影響一般專案；人類無法建立或修改特殊專案，與 issue 一致。
- 元件預覽重用既有的 GitHub App、檔案快取與 KiCanvas，只多一個 3D 動態區塊。

### 負面與風險
- KiCanvas 在 `kicanvas.org` 載入（ADR 0006），符號與封裝的預覽依賴它的檔案格式支援；若日後 KiCanvas 支援單檔，可移除包裝。
- 轉換不可復原且設定鎖定：轉錯只能刪除專案重建（元件庫 repo 隨刪除而釋放）。
- `occt-import-js` 的 wasm 約 7.6 MB，STEP 模型 12 MB 約需 7 秒（桌機實測）；手機較慢，介面在大檔案前提示。
- 私有 repo 需要 SuperGrid GitHub App 安裝在該 repo 所屬組織，否則顯示「App 尚未安裝」。

## 考慮過的替代方案

| 方案 | 為什麼沒採用 |
|---|---|
| 新增獨立的專案分頁「元件」 | issue 說明這種專案的差異只有「元件」知識庫子頁面，其餘與一般專案一致；放在知識庫分頁最小 |
| 由使用者直接建立特殊專案 | 違反 issue：種類只由程式新增，人類只能一般 → 特殊 |
| 特殊專案設定全部鎖定包含刪除 | 轉錯的專案無法清除；刪除不是「修改設定」 |
| 伺服器端把 STEP 轉成 glTF／VRML | Pi 5 4GB 上跑 OpenCascade 太重（NFR-6），且要新增常駐服務或轉檔工具鏈 |
| 只用 KiCanvas 預覽 3D | KiCanvas 沒有 3D 檢視 |
| 自行寫 `.kicad_sym` 的 SVG 轉譯 | 與 KiCanvas 重複，且要維護符號圖形的所有圖元 |
