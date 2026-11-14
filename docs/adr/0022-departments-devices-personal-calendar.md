# 0022. 部門由系統設定管理、無資料夾、登入裝置、個人日曆、GitHub App 設定進資料庫

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/14 |
| 決策者 | 郭又寧 |
| 相關需求 | KB-35 至 KB-38、SYS-3、SYS-4、AUTH-8、CAL-2、NTF-6、OVR-3、OVR-4、NFR-5 |
| 取代 | ADR 0013 中「共用日曆」的部分；requirements KB-35 原本「在知識庫新增部門」的條文 |

## 背景

2026/11/14 的一批需求改變了幾個已實作的決定：部門原本在知識庫總覽新增、日曆原本是全組織共用、知識庫有資料夾、GitHub App 憑證只能放 `.env`，管理員因此在個人設定看到無法處理的「需要管理員設定」。

## 決策

1. **部門唯一來源是系統設定。** 儲存沿用 `kb_pages.kind = 'department'` 加 `kb_departments`、`kb_department_links`（遷移成本最低，既有部門與底下頁面原封不動），只是管理入口搬到系統設定，並新增刪除與排序。知識庫沒有任何新增部門的入口；任務的「相關部門」從同一份清單多選（仍存在 `work_item_labels`，部門改名時一併改名）。
2. **移除資料夾。** 遷移 0010 把 `kind = 'folder'` 轉成 `page`，約束只允許 `page`、`department`、`database`、`row`。任何頁面都可以有子頁面。
3. **登入裝置。** `sessions` 加 `last_active_at`、`device_name`。請求經過驗證時，距離上次更新超過一分鐘才寫入（避免每個請求都寫資料庫）。IP 依 `CF-Connecting-IP`、`X-Forwarded-For` 第一個位址、連線位址的順序取得。裝置類型與預設名稱由 User-Agent（含 Client Hints 的 `Sec-CH-UA-*` 欄位）在後端解析。撤銷即刪除該 session。
4. **個人日曆。** 登入時 Google 授權加上 `calendar.events` 與離線存取（better-auth 的 `scope`、`accessType: "offline"`），token 沿用 better-auth 加密儲存在 `accounts`。同步時以 `auth.api.getAccessToken` 取得可用的 access token（過期自動更新），不自行處理 refresh token。`calendar_targets` 一位成員一列（`kind = 'personal'`）。任務推送給負責人，專案開始與截止推送給專案負責人。授權失效時，個人設定的「重新連結」重新走一次 Google 登入授權。移除全組織共用日曆。
5. **GitHub App 設定進資料庫。** 存在 `system_settings` 的 `github.app`（加密）；GitHub 服務每次動作前重新讀取（10 秒快取），設定後不必重啟，API 與 worker 都生效；`.env` 是後備。
6. **共用圖示登錄。** `components/app/glyphs.ts` 是唯一允許 import lucide-react 的地方；元件以語意名稱取用。對照表在 design.md 7.1。
7. **「通知與 Google」更名「外部整合」**，內容是通知整合（Slack、Discord、Zulip）與 GitHub App。

## 後果

### 正面
- 部門只有一份，知識庫、任務、系統設定不會互相矛盾。
- 管理員能在介面完成 GitHub App 設定，不用碰 `.env`。
- 每個人的日曆就是自己的，不需要管理員維護共用日曆。

### 負面與風險
- 個人日曆要求每位成員在登入時授權日曆權限；Google OAuth 同意畫面必須列出 `calendar.events`，在 Google Cloud 完成驗證前有「未驗證應用程式」警告（內部使用可接受）。
- 既有的 `shared` 日曆資料被刪除，已推送到共用日曆的事件不會自動從 Google 清除（需要管理員手動刪除那個日曆）。
- 任務的相關部門以名稱儲存，部門改名靠同步更新維持一致。
- 實機的 Google、GitHub 授權流程無法在這台電腦驗證，列在 docs/operations/deploy.md 的人工清單。

## 考慮過的替代方案

- **獨立的 `departments` 資料表：** 結構較乾淨，但要搬動既有頁面的父子關係與權限，風險高、沒有新增使用者價值，沒採用。
- **個人日曆另做一套 OAuth 流程與 redirect URI：** 需要在 Google Cloud 多登記一個網址，也要自行保存 refresh token；沿用登入流程較簡單，沒採用。
- **相關部門改存部門 id：** 較嚴謹，但要改 GitHub 標籤同步與既有資料，沒採用。
