import { describe, expect, it } from "vitest";
import type { Db } from "../db/client.js";
import type { EventRow } from "../events/dispatcher.js";
import { buildMessage } from "./messages.js";

function mockDb(users: { id: string; name: string; email?: string; githubLogin?: string | null }[], projectName = "SuperGrid") {
  let call = 0;
  return {
    select: () => ({
      from: () => ({
        where: async () => {
          call++;
          if (call === 1) return users;
          return [{ name: projectName }];
        },
      }),
    }),
  } as unknown as Db;
}

function makeEvent(overrides: Partial<EventRow>): EventRow {
  return {
    id: 1,
    type: "task.status_changed",
    projectId: "proj-1",
    actorId: null,
    subjectType: "work_item",
    subjectId: "item-1",
    payload: {},
    createdAt: new Date(),
    dispatchedAt: null,
    ...overrides,
  };
}

describe("buildMessage", () => {
  it("resolves full user name from actorId", async () => {
    const db = mockDb([{ id: "u1", name: "郭又寧", email: "yn@example.com", githubLogin: "yn-gh" }]);
    const msg = await buildMessage(
      db,
      makeEvent({ actorId: "u1", payload: { title: "修復推播", to: "done" } }),
      "https://sg.example.com",
    );
    expect(msg?.text).toBe("郭又寧 將「修復推播」改為「完成」");
  });

  it("resolves full SuperGrid user name from GitHub actorLogin when actorId is null", async () => {
    const db = mockDb([{ id: "u1", name: "郭又寧", email: "yn@example.com", githubLogin: "yn-gh" }]);
    const msg = await buildMessage(
      db,
      makeEvent({ actorId: null, payload: { title: "修復推播", to: "closed", actorLogin: "YN-GH", fromGitHub: true } }),
      "https://sg.example.com",
    );
    expect(msg?.text).toBe("郭又寧 將「修復推播」改為「關閉」");
  });

  it("falls back to GitHub login instead of 某位成員 when GitHub user is unlinked", async () => {
    const db = mockDb([]);
    const msg = await buildMessage(
      db,
      makeEvent({ actorId: null, payload: { title: "修復推播", to: "closed", actorLogin: "octocat", fromGitHub: true } }),
      "https://sg.example.com",
    );
    expect(msg?.text).toBe("octocat 將「修復推播」改為「關閉」");
  });

  it("resolves requester and reviewer full names for pr.review_requested", async () => {
    const db = mockDb([
      { id: "u1", name: "郭又寧", email: "yn@example.com", githubLogin: "yn-gh" },
      { id: "u2", name: "林小明", email: "xm@example.com", githubLogin: "xm-gh" },
    ]);
    const msg = await buildMessage(
      db,
      makeEvent({
        type: "pr.review_requested",
        actorId: "u1",
        subjectType: "pull_request",
        payload: { userId: "u2", login: "xm-gh", requester: "yn-gh", title: "PR #42", url: "https://github.com/org/repo/pull/42" },
      }),
      "https://sg.example.com",
    );
    expect(msg?.text).toBe("郭又寧 要求 林小明 審查「PR #42」");
  });

  it("falls back to email when user name is blank", async () => {
    const db = mockDb([{ id: "u1", name: "  ", email: "yn@example.com", githubLogin: null }]);
    const msg = await buildMessage(
      db,
      makeEvent({ actorId: "u1", payload: { title: "修復推播", to: "in_progress" } }),
      "https://sg.example.com",
    );
    expect(msg?.text).toBe("yn@example.com 將「修復推播」改為「進行中」");
  });
});
