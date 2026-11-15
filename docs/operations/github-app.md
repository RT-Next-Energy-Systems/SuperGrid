# GitHub App 設定（ADR 0002、ADR 0006、ADR 0012、ADR 0013）

SuperGrid 以 GitHub App 存取 repo。權限採最小範圍（NFR-4）。

**憑證只放在伺服器的 `.env`（SYS-4）：** `GITHUB_APP_ID`、`GITHUB_APP_PRIVATE_KEY`、`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`GITHUB_APP_SLUG`、`GITHUB_WEBHOOK_SECRET`。介面不顯示、也不需要手動填入；改完 `.env` 重啟 api 與 worker 就生效（`docker compose -f compose.prod.yml up -d --force-recreate api worker`）。沒設定時 GitHub 功能停用，其餘功能照常。

## 目前的 App（2026/11/13）

| 項目 | 值 |
|---|---|
| 名稱 | SuperGrid RTnexen（`SuperGrid` 與 `SuperGrid App` 已被其他 GitHub 帳號保留，名稱全站唯一） |
| slug | `supergrid-rtnexen` |
| 擁有者 | @Ryan970714（只能安裝在這個帳號） |
| Webhook | 未啟用：本機部署沒有公開網址，靠 worker 每 10 分鐘同步與「重新同步」按鈕。部署到 Pi 後在 App 設定啟用並填入 `https://<網域>/api/github/webhook` 與 secret |
| Callback URL | `http://localhost:8080/api/me/github/callback`、`http://localhost:5173/api/me/github/callback`、`https://supergrid.rtnexen.com/api/me/github/callback`（Pi 的正式網域；沒登記這一條，Pi 上連結 GitHub 帳號會失敗） |
| Pi 的 `.env` | 必須和本機用同一個 App：`GITHUB_APP_ID`、`GITHUB_APP_SLUG`、`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`GITHUB_APP_PRIVATE_KEY`。缺其中的 Client ID 或 Secret 時，`/api/me/github` 回 `githubAvailable:false`，介面顯示 GitHub 無法連接（2026/11/15 Pi 就是這樣） |

要安裝到組織的 repo，需把 App 改為「Any account」，或改在組織設定下建立 App。

## 建立

GitHub → Settings → Developer settings → GitHub Apps → New GitHub App（組織的 App 建在組織設定下）。

| 欄位 | 值 |
|---|---|
| Homepage URL | `https://<網域>` |
| Callback URL | `https://<網域>/api/me/github/callback`（成員連結自己的 GitHub 帳號用） |
| Request user authorization (OAuth) during installation | 不勾選 |
| Webhook URL | `https://<網域>/api/github/webhook` |
| Webhook secret | 隨機字串，填入 `GITHUB_WEBHOOK_SECRET` |

### Repository permissions

| 權限 | 等級 | 用途 |
|---|---|---|
| Issues | Read and write | 讀取 Issue；在 SuperGrid 建立與修改 Issue（TSK-3） |
| Contents | Read-only | 提交、分支、tag、KiCad 檔案（GIT、CKT） |
| Metadata | Read-only | 必要 |
| Pull requests | Read-only | PR 清單與審查者（COD-1） |
| Actions | Read-only | CI 結果與失敗的 job（COD-2） |
| Commit statuses | Read-only | DRC/ERC 結果（CKT-4） |

其他權限一律不要開。

### Subscribe to events

Issues、Pull request、Push、Create、Delete、Workflow run、Release、Status、Repository。

## 環境變數

| 變數 | 來源 |
|---|---|
| `GITHUB_APP_ID` | App 設定頁的 App ID |
| `GITHUB_APP_PRIVATE_KEY` | 產生 private key 後的 PEM 內容；`.env` 中換行以 `\n` 表示 |
| `GITHUB_WEBHOOK_SECRET` | 上面的 webhook secret |
| `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET` | App 設定頁的 Client ID 與產生的 client secret |
| `GITHUB_APP_SLUG` | App 網址 `github.com/apps/<slug>` 的最後一段 |

## 安裝與綁定

1. 把 App 安裝到要使用的 repo（或整個組織）。
2. 在 SuperGrid 專案設定的「Repo」新增 `owner/name`。worker 會自動連結並做第一次同步；之後由 webhook 增量更新，並每 10 分鐘校正一次。
3. 電路 repo 若要顯示 DRC/ERC，把 [docs/templates/kicad-checks.yml](../templates/kicad-checks.yml) 放到 `.github/workflows/`。

## 已知限制

- 在 SuperGrid 建立的 Issue，GitHub 上的作者是 App；內文最後註記實際建立者（ADR 0002）。
- 成員要自己在「我的帳號」連結 GitHub，GitHub Issue 的負責人才會對應到成員（OVR-2）。未連結的負責人以 GitHub 帳號名稱顯示。
- 提交記錄每個分支最多讀取約 3000 筆歷史（每頁 100 筆、30 頁）；更早的提交不會出現在樹狀圖。
