// 便利貼、共用範本庫、成員自訂欄位與角色組織圖的字串（#99、#100、#101；NOTE-1 至 NOTE-4、TSK-9、AUTH-9、AUTH-10，ADR 0056）。
// 用語：臺灣用語、動詞開頭的按鈕、不用驚嘆號與「請」；上層已出現的詞不再重複（CLAUDE.md 工作規則 10）。
export const r7Messages = {
  // 便利貼（#99）
  "nav.notes": "便利貼",
  "tab.notes": "便利貼",
  "note.new": "新增",
  "note.filter.open": "進行中",
  "note.filter.done": "已完成",
  "note.filter.all": "全部",
  "note.filter.allLabels": "全部標籤",
  "note.status.open": "進行中",
  "note.status.done": "已完成",
  "note.body": "內容",
  "note.empty": "還沒有便利貼。記下不屬於任務、但需要留存的事。",
  "note.emptyFiltered": "沒有符合條件的便利貼。",
  "note.meta": "{name}・{time}更新",
  "note.delete": "刪除",
  "note.deleted": "已刪除「{title}」",
  "note.doneToast": "已完成「{title}」",

  // 共用範本庫（#100）
  "template.shared": "範本由全平台共用，任務與便利貼都能套用；只有建立者與「管理共用範本」權限可以修改。",
  "perm.templates.manage": "管理共用範本",

  // 角色上級與組織圖（#101）
  "role.parent": "上級角色",
  "role.parent.none": "無（最上層）",
  "role.parent.hint": "只影響組織圖的上下關係，不會繼承權限。",
  "role.parentOf": "上級：{name}",
  "role.tree": "組織圖",
  "role.tree.hint": "依各角色的「上級角色」自動排列，點角色可看成員。",
  "role.tree.empty": "還沒有角色。",
  "role.tree.members": "{name} 的成員",
  "role.tree.noMembers": "沒有成員。",
  "role.tree.edit": "編輯角色",

  // 成員自訂欄位（#101）
  "member.field.add": "新增欄位",
  "member.field.menu": "欄位「{name}」",
  "member.field.rename": "欄位名稱",
  "member.field.delete": "刪除欄位",
  "member.field.deleteConfirm": "刪除欄位「{name}」？所有成員在這一欄的資料會一起刪除，無法復原。",
  "member.locked.google": "來自 Google 帳號，無法修改",
  "member.locked.derived": "由角色計算，無法直接修改",
  "member.locked.permission": "沒有修改權限",

  // 錯誤
  "error.limit_reached": "已達上限，刪除不用的項目後再新增。",
  "error.parent_cycle": "不能把自己或自己的下級設為上級。",
  "error.parent_not_found": "找不到這個上級角色，重新整理後再試。",
} as const;
