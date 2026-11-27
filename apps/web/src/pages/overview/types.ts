// 總覽的資料形狀（GET /overview 與輔助端點，ADR 0049）。
import type { Approval } from "../../components/app/AiApprovals";
import type { Health, WorkItem } from "../project/types";

export type OverviewItem = WorkItem & { projectName: string };
export type Scope = "me" | "team";
export type ActivityFilter = "all" | "mine" | "ai";

export interface Activity {
  id: number;
  type: string;
  projectId: string;
  projectName: string | null;
  actor: { name: string; avatarUrl: string | null } | null;
  title: string | null;
  subjectUser: string | null;
  to: string | null;
  login: string | null;
  /** AI 代成員執行（AI-6）：例如 "ai:Claude Code"。 */
  via?: string | null;
  /** 事件的目標頁面（任務開抽屜、PR 到 GitHub、知識庫頁面）。 */
  href: string;
  external: boolean;
  createdAt: string;
}

export interface Milestone {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  dueDate: string;
}

export interface Notice {
  id: string;
  title: string;
  pageId: string | null;
  /** 有連結頁面但這位成員看不到：只顯示公告標題，不給連結。 */
  restricted: boolean;
  departmentId: string | null;
  departmentName: string | null;
  pinnedByName: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface KbShortcut {
  id: string;
  title: string;
  kind: string;
  icon: string | null;
  projectName: string | null;
  updatedAt: string;
}

export interface ActionQueue {
  pendingApprovals: Approval[];
  pendingReviews: { projectId: string; projectName: string; repo: string; number: number; title: string; url: string; ci: "success" | "failure" | "running" | null }[];
  unreadInbox: { count: number; latest: { id: string; title: string; href: string; projectId: string | null; createdAt: string }[] };
  calendarSyncFailedCount: number;
  ciFailures: { projectId: string; projectName: string; repoId: string; repo: string; url: string }[];
  pendingGithubItems: number;
}

export interface WorkloadRow {
  userId: string;
  name: string;
  avatarUrl: string | null;
  openCount: number;
  inProgressCount: number;
  overdueCount: number;
  completedLast7dCount: number;
}

export interface TeamData {
  workload: WorkloadRow[];
  triage: OverviewItem[];
  triageCount: number;
  trends: { date: string; created: number; completed: number }[];
  distribution: { status: Record<string, number>; priority: Record<string, number> };
  totals: { open: number; overdue: number };
  insights: {
    atRiskProjects: { id: string; name: string; dueDate: string | null; health: Health | null; overdueCount: number; reasons: ("due_soon" | "health")[] }[];
    staleInProgress: OverviewItem[];
  };
}

export interface Overview {
  today: string;
  scope: Scope;
  myTasks: OverviewItem[];
  upcoming: OverviewItem[];
  activity: Activity[];
  createdByMe: OverviewItem[];
  recentCompleted: OverviewItem[];
  milestones: Milestone[];
  actionQueue: ActionQueue;
  kbShortcuts: { favorites: KbShortcut[]; recent: KbShortcut[] };
  notices: Notice[];
  team?: TeamData;
}

export interface AgendaItem {
  key: string;
  layer: "personal" | "team" | "project" | "task" | "google";
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  done: boolean;
  href: string | null;
  eventId: string | null;
  projectName: string | null;
}

export interface Alerts {
  server: { configured: boolean; issues: { kind: "throttled" | "under_voltage" | "high_temp" | "disk_full"; detail: string }[] } | null;
  reports: { projectId: string; projectName: string; repoId: string; repo: string; path: string; kind: "erc" | "drc"; errors: number; warnings: number }[];
}

/** 顯示偏好（OVR-6）：各區塊可以個別隱藏，記在這個瀏覽器的 localStorage。 */
export const SECTIONS = ["notices", "actions", "tasks", "projects", "kb", "agenda", "upcoming", "activity"] as const;
export type Section = (typeof SECTIONS)[number];
