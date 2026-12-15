// 資料保留與壓縮政策（docs/operations/resource-policy.md、ADR 0053）：所有「多久以後刪、多久以後壓縮」的數字只放在這裡。
// 新增會持續成長的資料表時，先在這裡加一列政策，再到 retention.ts 實作清理，並更新 resource-policy.md 的清單。
export const DAY = 86_400_000;

export const RETENTION = {
  /** 過期的登入工作階段、驗證碼、OAuth 授權碼：過期後再留一天（時鐘誤差與除錯）。 */
  expiredGraceDays: 1,
  /** 過期的 OAuth access／refresh token。 */
  oauthTokenDays: 30,
  /** 已決定或已過期的 AI 核准。 */
  aiApprovalDays: 90,
  /** AI 呼叫稽核記錄（復原用的 undo 步驟過了這段時間也不再有意義）。 */
  aiActionDays: 180,
  /** 外部系統進站事件、GitHub webhook 投遞記錄：只用來去重與除錯。 */
  inboundEventDays: 30,
  webhookDeliveryDays: 30,
  /** 太久沒上線的登入裝置記錄（工作階段早已過期）。 */
  staleDeviceDays: 180,
  /** 垃圾桶：刪除超過這段時間的頁面永久刪除（KB-32 的「永久刪除」改為也會自動執行）。 */
  trashDays: 30,
  /** 便利貼的垃圾桶（NOTE-3）：刪除超過這段時間的便利貼永久刪除。 */
  noteTrashDays: 30,
} as const;

export const SNAPSHOTS = {
  /** 版本快照超過這個天數就以 gzip 壓縮存放。 */
  compressAfterDays: 7,
  /** 最近這段時間內的版本全部保留。 */
  keepAllDays: 2,
  /** 超過 keepAllDays 的版本，每天只留最後一個，直到這個天數。 */
  keepDailyDays: 30,
  /** 更舊的版本，每週只留最後一個，直到這個天數；再舊的刪除。 */
  keepWeeklyDays: 180,
} as const;
