import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";

const { kbData, mockStorage } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  return {
    mockStorage,
    kbData: {
      spaces: [
        { id: "team-1", kind: "team" as const, projectId: null, name: null },
        { id: "proj-1", kind: "project" as const, projectId: "p1", name: "SuperGrid" },
      ],
      trees: {
        "team-1": {
          canEdit: true,
          pages: [{ id: "pg-1", title: "首頁文件", kind: "page" as const, icon: null, parentId: null, position: 0 }],
        },
        "proj-1": {
          canEdit: true,
          pages: [{ id: "pg-2", title: "架構說明", kind: "page" as const, icon: null, parentId: null, position: 0 }],
        },
      },
      favorites: [],
      loaded: true,
      reload: vi.fn(),
    },
  };
});

vi.stubGlobal("localStorage", mockStorage);
vi.stubGlobal("window", {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  location: { pathname: "/", search: "" },
});

vi.mock("../../lib/device", () => ({
  useDevice: () => ({ device: "tablet", touch: true, isDesktop: false, isTabletLandscape: false }),
}));

vi.mock("../../lib/router", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../lib/router")>();
  return {
    ...orig,
    match: () => null,
    navigate: vi.fn(),
    usePath: () => "/",
    useSearch: () => new URLSearchParams(),
  };
});

vi.mock("./PageTree", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./PageTree")>();
  return {
    ...orig,
    useKbData: () => kbData,
  };
});

import { PageSidebar } from "./PageSidebar";

describe("PageSidebar (#94)", () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  it("展開時不再重複渲染「知識庫」按鈕或 /kb 入口", () => {
    const html = renderToStaticMarkup(<PageSidebar />);
    expect(html).not.toContain(`>${t("nav.kb")}<`);
    expect(html).not.toContain('href="/kb"');
    expect(html).toContain(t("side.pages"));
    expect(html).toContain("首頁文件");
  });

  it("collapsible=false（桌面知識庫內容欄）不顯示「頁面」收合鈕，即使 sg:kb-closed=1 仍展開頁面樹", () => {
    mockStorage.setItem("sg:kb-closed", '["1"]');
    const html = renderToStaticMarkup(<PageSidebar collapsible={false} />);
    expect(html).not.toContain(`>${t("side.pages")}<`);
    expect(html).not.toContain(`aria-label="${t("nav.expandKb")}"`);
    expect(html).toContain("首頁文件");
    expect(html).toContain("架構說明");
  });

  it("Shell 用雙層側欄：/kb 入口只有一個，模組第二層只宣告專案與知識庫、不依路徑切換 sidebar", () => {
    const shell = readFileSync(join(import.meta.dirname, "Shell.tsx"), "utf8");
    const kbMatches = shell.match(/href:\s*"\/kb"/g) ?? [];
    // nav 與 tools 各一筆（沒有額外側欄重複入口）
    expect(kbMatches.length).toBe(2);
    expect(shell).not.toContain("NavGroupRow");
    expect(shell).toContain('layout="dual"');
    // 第二層的模組內容：專案清單（children）、知識庫頁面樹（panel，/kb 總覽本身就是樹，不重複）
    expect(shell).toMatch(/href: "\/projects",[\s\S]*?children: projectList/);
    expect(shell).toContain('panel: path === "/kb" ? undefined : <PageSidebar collapsible={false} />');
    // 其餘模組不在 nav 宣告第二層：設定、收件匣、日曆由頁面以 ShellPanel 放入；首頁、便利貼沒有第二層
    for (const href of ["/", "/calendar", "/inbox", "/notes"]) {
      const line = shell.split("\n").find((l) => l.includes(`{ href: "${href}", label: t(`) && l.includes("icon:"));
      expect(line, href).toBeTruthy();
      expect(line).not.toMatch(/\b(panel|children):/);
    }
    expect(shell).not.toMatch(/\bsidebar=\{/);

    const kitShell = readFileSync(join(import.meta.dirname, "../../../../../docs/design-system/ui-kit/components/shell.tsx"), "utf8");
    expect(kitShell).toContain("openDrawer: () => {}");
    expect(kitShell).toContain("if (!sideLayout) setToolsOpen(true)");
  });
});
