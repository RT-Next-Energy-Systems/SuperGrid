import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { StatusIcon } from "../../components/app/icons";
import { boardColumns } from "./TaskBoard";
import { optimisticPatch } from "./optimistic";

describe("optimisticPatch（任務樂觀更新）", () => {
  it("狀態改成完成或關閉時 isCompleted 為 true，其他狀態（含審查中 in_review）為 false", () => {
    expect(optimisticPatch({ status: "done" })).toEqual({ status: "done", isCompleted: true });
    expect(optimisticPatch({ status: "closed" })).toEqual({ status: "closed", isCompleted: true });
    expect(optimisticPatch({ status: "in_progress" })).toEqual({ status: "in_progress", isCompleted: false });
    expect(optimisticPatch({ status: "in_review" })).toEqual({ status: "in_review", isCompleted: false });
  });

  it("優先級可以清空；不認得的欄位（負責人、標籤）不套用", () => {
    expect(optimisticPatch({ priority: null })).toEqual({ priority: null });
    expect(optimisticPatch({ assigneeIds: ["u1"], labels: [{ name: "x" }] })).toEqual({});
  });
});

describe("GitHub Issue 分類（#12）", () => {
  it("GitHub Issue 看板依序提供「開啟、審查中、關閉」三欄，一般任務維持「待辦、進行中、完成」", () => {
    expect(boardColumns(false, "status").map((c) => [c.key, c.label])).toEqual([
      ["open", "開啟"],
      ["in_review", "審查中"],
      ["closed", "關閉"],
    ]);
    expect(boardColumns(true, "status").map((c) => [c.key, c.label])).toEqual([
      ["todo", "待辦"],
      ["in_progress", "進行中"],
      ["done", "完成"],
    ]);
  });

  it("StatusIcon 為 in_review 繪製 --warn 警示色圖示", () => {
    const html = renderToStaticMarkup(createElement(StatusIcon, { status: "in_review" }));
    expect(html).toContain("text-warn");
  });
});
