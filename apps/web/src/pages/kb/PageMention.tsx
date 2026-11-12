// 頁面引用（KB-6 至 KB-9）：行內節點只存頁面 id，標題在顯示時向後端查詢。
// 改名或移動不影響連結；無權限時只顯示「無權限」，不洩漏標題。
import { mergeAttributes, Node } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { FileText, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";

type Resolved = { status: "ok"; title: string } | { status: "forbidden" } | { status: "missing" };

// 同一頁的多個引用共用查詢結果；批次送出。
const cache = new Map<string, Promise<Resolved>>();
let queue: { id: string; resolve: (r: Resolved) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function resolvePage(id: string): Promise<Resolved> {
  let p = cache.get(id);
  if (!p) {
    p = new Promise((resolve) => {
      queue.push({ id, resolve });
      timer ??= setTimeout(async () => {
        const batch = queue;
        queue = [];
        timer = null;
        const res = await api<{ pages: ({ id: string } & Resolved)[] }>("GET", `/kb/resolve?ids=${batch.map((b) => b.id).join(",")}`);
        for (const item of batch) {
          const found = res.ok ? res.data.pages.find((p) => p.id === item.id) : undefined;
          item.resolve(found ?? { status: "missing" });
        }
      }, 30);
    });
    cache.set(id, p);
    // 標題可能改變：一分鐘後重新查詢。
    setTimeout(() => cache.delete(id), 60_000);
  }
  return p;
}

function MentionView({ node }: ReactNodeViewProps) {
  const pageId = node.attrs.pageId as string;
  const [state, setState] = useState<Resolved | null>(null);
  useEffect(() => {
    let alive = true;
    void resolvePage(pageId).then((r) => alive && setState(r));
    return () => {
      alive = false;
    };
  }, [pageId]);

  const base = "mx-0.5 inline-flex items-center gap-1 rounded-control px-1 align-baseline text-base";
  if (!state) return <NodeViewWrapper as="span" className={`${base} bg-subtle text-secondary`}>…</NodeViewWrapper>;
  if (state.status !== "ok") {
    return (
      <NodeViewWrapper as="span" className={`${base} bg-subtle text-secondary`}>
        <Lock size={12} strokeWidth={1.5} aria-hidden />
        {state.status === "forbidden" ? t("kb.noPermission") : t("kb.missing")}
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper as="span" className="inline">
      <a
        href={`/kb/${pageId}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          navigate(`/kb/${pageId}`);
        }}
        className={`${base} text-accent-ink underline decoration-1 underline-offset-2 hover:bg-subtle`}
      >
        <FileText size={12} strokeWidth={1.5} aria-hidden />
        {state.title || t("kb.untitled")}
      </a>
    </NodeViewWrapper>
  );
}

interface SearchResult {
  id: string;
  title: string;
  spaceName: string | null;
}

function SuggestionList({ items, active, onPick }: { items: SearchResult[]; active: number; onPick: (i: number) => void }) {
  return (
    <div role="listbox" className="w-72 rounded-popover border border-border bg-surface py-1 text-primary shadow-[0_8px_24px_rgba(20,33,61,.12)]">
      {items.length === 0 && <div className="px-3 py-2 text-small text-secondary">{t("kb.noResults")}</div>}
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(i);
          }}
          className={`flex h-9 w-full items-center gap-2 px-3 text-left text-base ${i === active ? "bg-subtle" : ""}`}
        >
          <FileText size={14} strokeWidth={1.5} aria-hidden className="shrink-0 text-secondary" />
          <span className="truncate">{item.title || t("kb.untitled")}</span>
          <span className="ml-auto shrink-0 text-caption text-secondary">{item.spaceName ?? t("kb.team")}</span>
        </button>
      ))}
    </div>
  );
}

function suggestionRenderer() {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let props: SuggestionProps<SearchResult> | null = null;
  let active = 0;

  const draw = () => {
    if (!root || !props || !host) return;
    const rect = props.clientRect?.();
    if (rect) {
      host.style.left = `${Math.min(rect.left, window.innerWidth - 300)}px`;
      host.style.top = `${rect.bottom + 4}px`;
    }
    root.render(<SuggestionList items={props.items} active={active} onPick={(i) => props?.command(props.items[i]!)} />);
  };

  return {
    onStart(p: SuggestionProps<SearchResult>) {
      props = p;
      active = 0;
      host = document.createElement("div");
      host.style.position = "fixed";
      host.style.zIndex = "60";
      document.body.appendChild(host);
      root = createRoot(host);
      draw();
    },
    onUpdate(p: SuggestionProps<SearchResult>) {
      props = p;
      active = Math.min(active, Math.max(p.items.length - 1, 0));
      draw();
    },
    onKeyDown({ event }: SuggestionKeyDownProps) {
      if (!props) return false;
      if (event.key === "ArrowDown") {
        active = Math.min(active + 1, props.items.length - 1);
        draw();
        return true;
      }
      if (event.key === "ArrowUp") {
        active = Math.max(active - 1, 0);
        draw();
        return true;
      }
      if (event.key === "Enter" && props.items[active]) {
        props.command(props.items[active]!);
        return true;
      }
      if (event.key === "Escape") return true;
      return false;
    },
    onExit() {
      root?.unmount();
      host?.remove();
      root = null;
      host = null;
      props = null;
    },
  };
}

async function searchPages(query: string) {
  const res = await api<{ pages: SearchResult[] }>("GET", `/kb/search?q=${encodeURIComponent(query)}`);
  return res.ok ? res.data.pages.slice(0, 8) : [];
}

export const PageMention = Node.create({
  name: "pageMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-page-id"),
        renderHTML: (attrs) => ({ "data-page-id": attrs.pageId }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-page-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes)];
  },

  renderText({ node }) {
    return `[[${node.attrs.pageId}]]`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MentionView);
  },

  addProseMirrorPlugins() {
    const make = (char: string, key: string) =>
      Suggestion<SearchResult>({
        editor: this.editor,
        char,
        pluginKey: new PluginKey(key),
        allowSpaces: true,
        items: ({ query }) => searchPages(query),
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: "pageMention", attrs: { pageId: props.id } },
              { type: "text", text: " " },
            ])
            .run();
        },
        render: suggestionRenderer,
      });
    return [make("[[", "pageMentionBrackets"), make("@", "pageMentionAt")];
  },
});
