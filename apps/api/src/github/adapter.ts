// GitHub 回寫 adapter（ADR 0002、ADR 0004）：SuperGrid 上建立或修改的 Issue 送到 GitHub；新綁定的 repo 做第一次同步。
import { type Adapter, PermanentError } from "../events/dispatcher.js";
import { GitHubError } from "./client.js";
import { GitHubDisabledError, type GitHubService } from "./service.js";

export function githubAdapter(github: GitHubService): Adapter {
  return {
    name: "github",
    async targets(_ctx, event) {
      await github.refresh();
      if (!github.enabled) return [];
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (event.type === "work_item.created" && payload.source === "github" && !payload.fromGitHub) return ["issue"];
      if (event.type === "work_item.updated" && payload.github) return ["issue"];
      if (event.type === "repo.added") return ["repo"];
      return [];
    },
    async deliver(_ctx, event, target) {
      try {
        if (target === "repo") {
          await github.syncRepo(event.subjectId);
          return;
        }
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        if (event.type === "work_item.created") return await github.createIssueFor(event.subjectId);
        return await github.updateIssueFor(event.subjectId, payload.github as Record<string, unknown>);
      } catch (err) {
        if (err instanceof GitHubDisabledError) throw new PermanentError(err.message);
        // 權限不足、repo 不存在：重試沒有意義。
        if (err instanceof GitHubError && [403, 404, 410, 422].includes(err.status)) throw new PermanentError(err.message);
        throw err;
      }
    },
  };
}
