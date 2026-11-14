# 0025. 登入只要基本資料，日曆權限改在個人設定追加授權

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/15 |
| 決策者 | 郭又寧 |
| 相關需求 | AUTH-1、CAL-2 |
| 取代 | ADR 0022 決策第 4 項中「登入時 Google 授權加上 `calendar.events`」與「重新連結重新走一次 Google 登入授權」；其餘（token 存 `accounts`、`getAccessToken`、一人一列個人日曆）沿用 |

## 背景

2026/11/15 回報兩個問題：

1. **個人設定的 Google 日曆無法連結。** 原因在 better-auth：以 `signIn.social` 重新登入時，既有帳號的 token 會更新，但 **`accounts.scope` 刻意不更新**（只有 `linkSocial` 會合併 scope，見 better-auth 的 `oauth2/link-account`）。所以在加入日曆權限之前就註冊的成員，按「連結」重新登入後，`scope` 仍沒有 `calendar`，`calendarLinked()` 一直是 false，介面永遠顯示「尚未授權」。
2. **Google 登入時出現「未驗證／測試中」警告。** `calendar.events` 是 Google 的**敏感範圍**：只要登入就要求它，同意畫面就必須通過 Google 驗證才能擺脫警告與 100 位使用者上限；專案停在「測試中」時，還有只有測試使用者能登入、refresh token 7 天過期的限制。

## 決策

1. **登入只要求基本範圍**（`openid`、`email`、`profile`，非敏感）。同意畫面發布為「正式版」後，這些範圍不需要驗證，登入不再出現未驗證警告。
2. **日曆權限在個人設定按「連結」時才追加。** 前端呼叫 `authClient.linkSocial({ provider: "google", scopes: [calendar.events], additionalParams: { prompt: "consent" }, loginHint })`。`linkSocial` 會把新範圍合併進 `accounts.scope` 並更新 refresh token；Google 端以 `include_granted_scopes`（better-auth 預設開啟）做增量授權。`prompt=consent` 確保回傳 refresh token（背景同步需要）。
3. **provider 維持 `accessType: "offline"`，`prompt` 改為 `select_account`。** 登入不再每次跳同意畫面。
4. **連結失敗要看得到。** 回到 `/settings/account?calendar=error` 時顯示錯誤（常見原因：選了不同的 Google 帳號，better-auth 預設拒絕不同 Email 的連結；或沒有同意日曆權限）。
5. **Google Cloud 端要做的事不在程式碼裡：** 把 OAuth 同意畫面發布為「正式版」；`calendar.events` 仍是敏感範圍，不通過驗證時，成員按「連結」會看到「Google 尚未驗證這個應用程式」的警告（可在警告頁選「進階」繼續，上限 100 位使用者）。步驟見 docs/operations/deploy.md。

## 後果

### 正面
- 登入畫面乾淨：發布為正式版即可，不必先通過日曆範圍的驗證。
- 日曆連結不再依賴「重新登入會更新 scope」這個不成立的假設；已註冊的成員也能連結。
- 只有想用個人日曆的成員才會看到日曆權限與（未驗證時的）警告。

### 負面與風險
- 連結多一次 Google 授權畫面。
- `linkSocial` 要求與登入相同的 Email；用不同 Google 帳號連結會失敗（有錯誤提示）。
- 既有已授予日曆權限的成員不受影響（`accounts.scope` 已含 `calendar`）。
- 實機授權流程無法在這台電腦驗證，列在 docs/operations/manual-checklist.md。

## 考慮過的替代方案

- **登入時照舊要求日曆權限，並把 `accounts.scope` 手動更新：** 要自己改 better-auth 的資料表，而且仍然每位成員登入都看到敏感範圍的警告，沒採用。
- **向 Google 申請日曆範圍驗證：** 需要網域、隱私權政策、示範影片與審查，是可以另外做的事，但不該擋住登入，沒採用為這次的解法。
- **改用 `calendar.app.created`（只管理自己建立的日曆）：** 範圍較小，但仍是敏感範圍，且推送到使用者主要日曆的需求改為專用日曆，沒採用。
