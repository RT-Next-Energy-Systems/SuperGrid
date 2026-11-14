# 0018. Zulip 整合：REST API 與機器人，不引入 zulip-js

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/14 |
| 決策者 | 郭又寧 |
| 相關需求 | NTF-5；延伸 ADR 0004（事件驅動整合） |

## 背景

維護者要求加入與 Zulip 的整合，先查官方文件與開源 repo。現有通知通道是 Discord、Slack 的 incoming webhook，由事件分發器的 adapter 送出（ADR 0004）。

## 官方文件確認的事實

| 項目 | 內容 | 來源 |
|---|---|---|
| 發訊息 | `POST /api/v1/messages`，參數 `type`、`to`（頻道名稱或 ID）、`topic`、`content`；`type` 可用 `stream`，Zulip 9.0 起也接受 `channel` | zulip.com/api/send-message |
| 驗證 | HTTP Basic，帳號是機器人 Email，密碼是 API key；API key 等於機器人的身分，要保密 | zulip.com/api/rest、api-keys |
| 錯誤 | JSON：`result: "error"`、`msg`、`code`（例如 `STREAM_DOES_NOT_EXIST`） | zulip.com/api/send-message |
| 訊息長度 | 沒有固定數字，應以伺服器註冊時回報的 `max_message_length` 為準 | zulip.com/api/send-message |
| 內容格式 | Zulip 風格的 Markdown；`@**名字**`、`@**all**` 會真的提及人 | 官方文件 |
| 其他進入方式 | 專用的 incoming webhook（`/api/v1/external/<整合名稱>?api_key=…&stream=…&topic=…`）、Slack 相容 webhook、outgoing webhook（Zulip 呼叫外部伺服器，需要公開網址） | zulip.readthedocs.io、zulip.com/integrations/doc/slack_incoming |

官方建議：內部工具要自己控制格式時，用 REST API 的發訊息端點；incoming webhook 是讓 Zulip 伺服器翻譯第三方服務的 webhook。Slack 相容 webhook 的格式轉換不一定乾淨，官方也建議長期改用原生整合以利用主題。

## 評估的開源 repo

| 專案 | 授權 | 評估 |
|---|---|---|
| zulip/zulip-js | MIT | 官方的 JavaScript 客戶端，涵蓋發訊息、事件佇列、頻道、使用者等。頁面顯示沒有發行版本、看不到最近提交日期；我們只用到三個端點（發訊息、`users/me`、`get_stream_id`），為此多一個相依套件不划算。**不引入**，直接用 fetch。 |
| zulip/zulip（伺服器） | Apache-2.0 | 伺服器本身，不是客戶端。**不引入**；只用它的文件確認 API 行為。 |
| python-zulip-api | Apache-2.0 | Python 客戶端，語言不符。**不引入**。 |

## 決策

- 新增 `zulip` 通道，用機器人的 REST API 發訊息；不使用 Slack 相容 webhook（格式不乾淨、不能指定主題以外的欄位）。
- 一個連線 = 一個站台、一個機器人、一個頻道加一個主題，沿用既有的「連線 → 通知頻道 → 專案規則」模型，不改資料表（`provider` 是文字欄位，不需要遷移）。
- 憑證（網址、機器人 Email、API key、頻道、主題）用既有的 AES-256-GCM 加密；API 不回傳金鑰。
- 建立連線前先驗證：`users/me`（網址與帳密）、`get_stream_id`（機器人看得到這個頻道），失敗時回報是哪個欄位。
- 只接受 https，拒絕 localhost、回送位址與雲端中繼資料位址，降低管理員介面被拿去打內部服務（SSRF）的風險。
- 訊息：標題粗體、內文、「開啟 SuperGrid」連結；把 `@**`、`@_**`、`@*` 的 `@` 後面加零寬空格，避免任務標題意外提及全員；超過長度時截斷。
- 錯誤處理：400（頻道不存在）、401、403、404 視為連線失效，標示錯誤、不重試；429 與 5xx 走既有的退避重試。

## 後果

### 正面
- 新增通道只需要一個 adapter 與一個建立連線的 route，符合 ADR 0004。
- 沒有新相依套件。

### 負面與風險
- 只實作「SuperGrid → Zulip」單向通知。「在 Zulip 對機器人下指令」（outgoing webhook）需要 Zulip 能連到 SuperGrid 的公開網址，上 Pi 與 Cloudflare Tunnel 之後再評估。
- 沒有真正的 Zulip 伺服器可測試，驗證與發訊息以假的 fetch 測試；上線前要用真實的 Zulip 實測一次。
- 目前以 `type=stream` 發送，若未來 Zulip 移除舊名稱，需要改成 `channel`。

## 考慮過的替代方案

- Slack 相容 webhook：沒採用，見上方。
- 專用 incoming webhook：沒採用，它是給 Zulip 翻譯第三方 webhook 用的，不是給我們主動發訊息用的。
- 使用者自己的帳號而不是機器人：沒採用，API key 等同帳號身分，機器人可以只給最小權限。
