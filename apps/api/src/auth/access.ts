// 誰可以登入（AUTH-1）。純函式，供 better-auth 的 hook 與測試使用。

/** 網域清單為空時不限制。比對不分大小寫，只比對 @ 之後的完整網域。 */
export function isEmailAllowed(email: string, allowedDomains: readonly string[]): boolean {
  if (allowedDomains.length === 0) return true;
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const domain = email.slice(at + 1).toLowerCase();
  return allowedDomains.includes(domain);
}

export type LoginCheck = { allowed: true } | { allowed: false; reason: "domain" | "inactive" };

export function checkLogin(
  user: { email: string; isActive?: boolean | null },
  allowedDomains: readonly string[],
): LoginCheck {
  if (user.isActive === false) return { allowed: false, reason: "inactive" };
  if (!isEmailAllowed(user.email, allowedDomains)) return { allowed: false, reason: "domain" };
  return { allowed: true };
}
