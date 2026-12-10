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
          pages: [{ id: "pg-1", title: "團隊手冊", kind: "page" as const, icon: null, parentId: null, position: 0 }],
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
  matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  location: { pathname: "/kb", search: "" },
});

vi.mock("../../lib/device", () => ({
  useDevice: () => ({ device: "desktop", touch: false, isDesktop: true, isPhone: false, isTablet: false, isTabletLandscape: false }),
}));

vi.mock("../../components/app/PageTree", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../components/app/PageTree")>();
  return {
    ...orig,
    useKbData: () => kbData,
  };
});

import { KbOverview } from "./KbOverview";

describe("KbOverview", () => {
  beforeEach(() => {
    mockStorage.clear();
  });

  it("桌面版 /kb 總覽直接顯示團隊與專案頁面樹（因 Shell 只在 /kb/:pageId 掛載側欄頁面樹）", () => {
    const html = renderToStaticMarkup(<KbOverview />);
    expect(html).toContain(t("kb.teamKnowledge"));
    expect(html).toContain("團隊手冊");
    expect(html).toContain(t("kb.projectKnowledge"));
    expect(html).toContain("SuperGrid");
    expect(html).toContain("架構說明");
  });
});
