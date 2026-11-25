import { describe, expect, it } from "vitest";
import { optimisticPatch } from "./optimistic";

describe("optimisticPatch（任務樂觀更新）", () => {
  it("狀態改成完成或關閉時 isCompleted 為 true，其他狀態為 false", () => {
    expect(optimisticPatch({ status: "done" })).toEqual({ status: "done", isCompleted: true });
    expect(optimisticPatch({ status: "closed" })).toEqual({ status: "closed", isCompleted: true });
    expect(optimisticPatch({ status: "in_progress" })).toEqual({ status: "in_progress", isCompleted: false });
  });

  it("優先級可以清空；不認得的欄位（負責人、標籤）不套用", () => {
    expect(optimisticPatch({ priority: null })).toEqual({ priority: null });
    expect(optimisticPatch({ assigneeIds: ["u1"], labels: [{ name: "x" }] })).toEqual({});
  });
});
