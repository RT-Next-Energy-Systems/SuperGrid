// 工作項的狀態與優先級圖示（design.md 第 7 節）。造型概念參考 Circle 的狀態圖示與優先級長條，
// 顏色一律走狀態 token（design.md 第 3 節），並由呼叫端提供文字或 aria-label，不單靠顏色。
import type { WorkItem } from "../../pages/project/types";

type Status = WorkItem["status"];
type Priority = NonNullable<WorkItem["priority"]>;

const common = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", "aria-hidden": true, focusable: false } as const;

export function StatusIcon({ status, className = "" }: { status: Status; className?: string }) {
  if (status === "done" || status === "closed") {
    return (
      <svg {...common} className={`${status === "done" ? "text-ok" : "text-muted-foreground"} ${className}`}>
        <circle cx="8" cy="8" r="6.25" fill="currentColor" />
        <path d="M5.2 8.3l2 2 3.6-4.2" stroke="var(--container)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "in_progress") {
    return (
      <svg {...common} className={`text-progress ${className}`}>
        <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" />
      </svg>
    );
  }
  if (status === "in_review") {
    return (
      <svg {...common} className={`text-warn ${className}`}>
        <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4a4 4 0 1 1 -4 4h4z" fill="currentColor" />
      </svg>
    );
  }
  // todo、open
  return (
    <svg {...common} className={`${status === "open" ? "text-ok" : "text-muted-foreground"} ${className}`}>
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const BARS: Record<Priority, number> = { low: 1, medium: 2, high: 3, urgent: 3 };

export function PriorityIcon({ priority, className = "" }: { priority: WorkItem["priority"]; className?: string }) {
  if (priority === "urgent") {
    return (
      <svg {...common} className={`text-danger ${className}`}>
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" />
        <path d="M8 4.5v4M8 10.6v.9" stroke="var(--container)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (!priority) {
    return (
      <svg {...common} className={`text-muted-foreground ${className}`}>
        <path d="M2 8h3M6.5 8h3M11 8h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  const n = BARS[priority];
  return (
    <svg {...common} className={`${priority === "high" ? "text-warn" : "text-muted-foreground"} ${className}`}>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={2 + i * 5} y={10 - i * 3.5} width="3" height={4 + i * 3.5} rx="1" fill="currentColor" opacity={i < n ? 1 : 0.25} />
      ))}
    </svg>
  );
}
