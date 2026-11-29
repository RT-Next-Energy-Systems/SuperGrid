// GitHub App 的最小 REST 客戶端（ADR 0002、ADR 0006）。不使用 octokit，以 fetch 與 node:crypto 實作。
import { createSign } from "node:crypto";

export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  apiUrl?: string;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function base64url(input: Buffer | string) {
  return Buffer.from(input).toString("base64url");
}

/** GitHub App 的 JWT（RS256，有效 9 分鐘，iat 往前 60 秒以容忍時鐘誤差）。 */
export function appJwt(cfg: GitHubAppConfig, now = Date.now()) {
  const iat = Math.floor(now / 1000) - 60;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat, exp: iat + 9 * 60, iss: cfg.appId }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${base64url(signer.sign(cfg.privateKey))}`;
}

export class GitHubClient {
  private readonly api: string;
  private readonly tokens = new Map<number, { token: string; expiresAt: number }>();

  constructor(
    private readonly cfg: GitHubAppConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.api = cfg.apiUrl ?? "https://api.github.com";
  }

  private async raw(path: string, init: RequestInit & { token: string }) {
    const url = path.startsWith("http") ? path : `${this.api}${path}`;
    const res = await this.fetchFn(url, {
      ...init,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "SuperGrid",
        authorization: `Bearer ${init.token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(30_000),
    });
    return res;
  }

  async installationTokenWithExpiry(installationId: number): Promise<{ token: string; expiresAt: string | null }> {
    const cached = this.tokens.get(installationId);
    if (cached && cached.expiresAt > Date.now() + 5 * 60_000) {
      return {
        token: cached.token,
        expiresAt: Number.isFinite(cached.expiresAt) ? new Date(cached.expiresAt).toISOString() : null,
      };
    }
    const res = await this.raw(`/app/installations/${installationId}/access_tokens`, {
      method: "POST",
      token: appJwt(this.cfg),
    });
    if (!res.ok) throw new GitHubError(`Installation token failed (${res.status})`, res.status);
    const body = (await res.json()) as { token: string; expires_at?: string | null };
    const parsedExp = body.expires_at ? Date.parse(body.expires_at) : Number.NaN;
    const expiresAtMs = Number.isFinite(parsedExp) ? parsedExp : Date.now() + 60 * 60_000;
    this.tokens.set(installationId, { token: body.token, expiresAt: expiresAtMs });
    return {
      token: body.token,
      expiresAt: Number.isFinite(parsedExp) ? new Date(parsedExp).toISOString() : null,
    };
  }

  async installationToken(installationId: number) {
    return (await this.installationTokenWithExpiry(installationId)).token;
  }

  /** 列出此 GitHub App 已安裝的 installation IDs。 */
  async listInstallations(): Promise<number[]> {
    const res = await this.raw("/app/installations?per_page=100", { method: "GET", token: appJwt(this.cfg) });
    if (!res.ok) throw new GitHubError(`List installations failed (${res.status})`, res.status);
    const items = (await res.json()) as { id: number }[];
    return items.map((i) => i.id);
  }

  /** 找出 repo 所屬的 installation；App 沒有安裝在該 repo 時回傳 null。 */
  async repoInstallation(owner: string, repo: string): Promise<number | null> {
    const res = await this.raw(`/repos/${owner}/${repo}/installation`, { method: "GET", token: appJwt(this.cfg) });
    if (res.status === 404) return null;
    if (!res.ok) throw new GitHubError(`Lookup installation failed (${res.status})`, res.status);
    return ((await res.json()) as { id: number }).id;
  }

  async request<T>(installationId: number, method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.installationToken(installationId);
    const res = await this.raw(path, { method, token, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) throw new GitHubError(`${method} ${path} failed (${res.status})`, res.status);
    if (res.status === 204) return null as T;
    return (await res.json()) as T;
  }

  /** 原始內容（檔案）。 */
  async rawContent(installationId: number, path: string): Promise<Buffer> {
    const token = await this.installationToken(installationId);
    const res = await this.fetchFn(`${this.api}${path}`, {
      headers: {
        accept: "application/vnd.github.raw+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "SuperGrid",
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new GitHubError(`GET ${path} failed (${res.status})`, res.status);
    return Buffer.from(await res.arrayBuffer());
  }

  /** 逐頁讀取（per_page=100），最多 maxPages 頁；stop 回傳 true 時提前結束。 */
  async paginate<T>(
    installationId: number,
    path: string,
    { maxPages = 10, stop, pick }: { maxPages?: number; stop?: (items: T[]) => boolean; pick?: (body: unknown) => T[] } = {},
  ): Promise<T[]> {
    const out: T[] = [];
    const sep = path.includes("?") ? "&" : "?";
    for (let page = 1; page <= maxPages; page++) {
      const body = await this.request<unknown>(installationId, "GET", `${path}${sep}per_page=100&page=${page}`);
      const items = pick ? pick(body) : (body as T[]);
      out.push(...items);
      if (items.length < 100 || stop?.(items)) break;
    }
    return out;
  }
}
