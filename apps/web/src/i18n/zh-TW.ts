// 繁體中文字串表（NFR-3）。新增語言時複製本檔並翻譯，元件不需修改。
export const zhTW = {
  "app.name": "SuperGrid",
  "login.signInWithGoogle": "使用 Google 登入",
  "login.denied": "無法使用這個帳號登入。需要管理員確認帳號已啟用，且網域在允許清單內。",
  "login.unavailable": "暫時無法連線到伺服器。稍後重新整理頁面。",
  "account.signOut": "登出",
  "account.avatarAlt": "{name} 的頭像",
} as const;

export type MessageKey = keyof typeof zhTW;
