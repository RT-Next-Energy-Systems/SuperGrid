// AI 待核准（AI-5）：設定的 AI 存取頁與總覽的「待我處理」共用同一套（UX-1：同一種能力只有一套 UI）。
// 顯示的是伺服器算出的實際差異，不是 AI 寫的描述；核准或拒絕後呼叫 onChange 讓呼叫端重新載入。
import { useEffect, useState } from "react";
import { t, tx } from "../../i18n";
import { api } from "../../lib/api";
import { formatFullDate } from "../../lib/format";
import { useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { G } from "./glyphs";
import { button } from "./styles";
import { SectionCard } from "./ui";

export interface Approval {
  id: string;
  tokenName: string;
  tool: string;
  status: "pending" | "approved" | "rejected" | "expired" | "failed";
  preview: { summary: string; items: Record<string, unknown>[] };
  expiresAt: string;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? v.join("、") || "—" : String(v));

/** 沒有任何待核准時整塊不出現，不佔版面（收件匣的通知連到 #approvals，?approval= 會捲到該筆）。framed=false 用於已有自己標題的區塊。 */
export function AiApprovals({ approvals, onChange, framed = true }: { approvals: Approval[]; onChange: () => Promise<unknown> | void; framed?: boolean }) {
  const focus = useSearch().get("approval");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (focus && approvals.length > 0) document.getElementById(`approval-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, approvals.length]);
  if (approvals.length === 0) return null;

  async function decide(a: Approval, decision: "approve" | "reject") {
    setBusy(a.id);
    const res = await api<{ summary?: string }>("POST", `/ai/approvals/${a.id}/${decision}`);
    setBusy(null);
    if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
    await onChange();
  }

  const list = (
    <ul className="flex flex-col gap-3">
      {approvals.map((a) => (
        <li key={a.id} id={`approval-${a.id}`} className={`flex flex-col gap-2 rounded-md border p-3 ${focus === a.id ? "border-ring" : ""}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <G.warning size={16} aria-hidden className="text-warn" />
            <span className="text-sm font-medium">{a.preview.summary}</span>
            <span className="text-xs text-muted-foreground">{t("ai.approval.by", { name: a.tokenName })}</span>
            <span className="text-xs text-muted-foreground">{t("ai.approval.expires", { time: formatFullDate(a.expiresAt) })}</span>
          </div>
          {/* 伺服器算出的實際差異（AI-5），不是 AI 寫的描述。 */}
          <ul className="flex flex-col gap-1 rounded-md bg-muted/50 p-2 text-xs">
            {a.preview.items.map((item, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <span className="font-medium">{String(item.title ?? item.taskId ?? "")}</span>
                {Array.isArray(item.changes) &&
                  (item.changes as { field: string; from: unknown; to: unknown }[]).map((ch) => (
                    <span key={ch.field} className="text-muted-foreground">
                      {ch.field}：{show(ch.from)} → {show(ch.to)}
                    </span>
                  ))}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={busy === a.id} className={button.sm.primary} onClick={() => void decide(a, "approve")}>
              {t("ai.approve")}
            </button>
            <button type="button" disabled={busy === a.id} className={button.sm.secondary} onClick={() => void decide(a, "reject")}>
              {t("ai.reject")}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
  return framed ? (
    <SectionCard id="approvals" title={t("ai.approvals")}>
      {list}
    </SectionCard>
  ) : (
    list
  );
}
