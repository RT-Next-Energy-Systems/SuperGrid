# 0023. 風扇控制：api 寫控制檔，主機上的 root 服務套用

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納（模式與安全機制已被 ADR 0029 擴充：加入 3 條溫控曲線，達 70°C 改為全速） |
| 日期 | 2026/11/15 |
| 相關需求 | SYS-5 |
| 相關決策 | ADR 0021（伺服器狀態）、ADR 0001（容器部署） |

## 背景

管理員要在伺服器狀態頁調整 Pi 5 風扇轉速，並看到即時 RPM。Pi 5 的風扇在 `/sys/class/hwmon/hwmonN/`（名稱 `pwmfan`）：`fan1_input` 是轉速，`pwm1`（0 到 255）可寫；預設由核心的 thermal zone（policy `step_wise`）依溫度自動調整。寫 `/sys` 需要主機的 root，api 容器沒有也不該有。

## 決策

1. **讀：api 直接讀。** 容器看得到主機的 `/sys/class/hwmon`，轉速與 PWM 是即時的，不經檔案，頁面每 2 秒更新。
2. **寫：控制檔加主機服務。** api 把想要的狀態（`{mode, percent}`）寫進 `$DATA_ROOT/control/fan.json`（先寫暫存檔再改名）；主機上以 root 執行的 `supergrid-fan.service`（`scripts/pi/fan-control.sh`）每 2 秒讀它、套用、並把結果寫進 `$DATA_ROOT/status/fan.json`。api 不需要任何額外權限，也不掛載 Docker socket。
3. **自動與手動。** Pi OS 的核心只有 `step_wise` 一種 thermal governor（`available_policies` 沒有 `user_space`），所以不切換 policy：手動時腳本每 2 秒直接寫 `pwm1`，`step_wise` 只在溫度跨過門檻時才改風扇，下一個週期就會被蓋回來。切回自動時，腳本先依目前溫度與 `trip_point_N_temp` 算出核心本來會設的等級，寫回 `cooling_device`（`pwm-fan`）的 `cur_state`，否則風扇會停在手動的轉速直到溫度跨過下一個門檻（2026/11/15 在真實的 Pi 上發現），之後不再碰 `pwm1`。
4. **安全。**
   - 控制檔由容器內的程序寫，當作不可信輸入：腳本只接受 `mode` 為 `auto`／`manual` 與 0 到 100 的整數，其餘一律當自動；不執行檔案內容。
   - SoC 溫度達 70°C（`SAFE_C`）強制回到自動，狀態檔標 `safety: true`，介面顯示「已自動切回自動模式」。
   - 服務停止（`SIGTERM`）時還原成自動；控制檔不存在或壞掉也是自動。
   - 權限 `system.server.fan`（控制風扇）預設只有管理員；API 另外要求服務有在回報狀態，否則回 503。
5. **安裝。** `setup.sh` 第 9 步（要 sudo）；systemd 單元加 `NoNewPrivileges`、`ProtectSystem=full`、`ProtectHome=read-only`，只開放寫狀態資料夾。

## 替代方案

| 方案 | 為什麼不選 |
|---|---|
| 給 api 容器 `privileged` 或掛載可寫的 `/sys` | 容器等於取得主機的控制權，風險遠大於調風扇的價值 |
| api 直接用 SSH 連回主機 | 要在容器存主機的私鑰；多一條認證路徑 |
| 只用 Pi 的 `config.txt` 風扇曲線 | 要改設定檔並重開機，不能在介面即時調整 |
| 檔案監看改 HTTP（主機服務開連接埠） | 多一個要認證的服務與連接埠；控制檔更簡單 |

## 後果

- 沒有安裝 `supergrid-fan.service` 時，頁面仍顯示即時轉速，控制項停用並說明原因。
- 手動設太低時，溫度達 70°C 會被腳本拉回自動；頁面也標示這個行為。
- 這個功能只適用有 `pwmfan` 的機器（Pi 5）；沒有時 `GET /server-status/fan` 回 `supported: false`，介面不顯示風扇控制。
- 未在真實硬體驗證：對 `thermal_zone0/policy` 與 `pwm1` 的寫入行為依核心文件與讀取到的結構（`pwmfan`、`cpu-thermal`、`step_wise`）設計，第一次啟用要看風扇是否真的隨拉桿改變。
