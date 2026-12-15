/** 分頁。library 是 KiCad 元件庫專案才有的「元件庫」分頁（PRJ-12）；notes 是專案便利貼（NOTE-2）。 */
export type Tab = "general" | "circuit" | "code" | "mechanical" | "kb" | "library" | "notes";
export type GroupKind = "circuit" | "code" | "mechanical";
/** 專案類型（PRJ-11）：standard 是一般專案；其餘是特殊專案，設定鎖定。 */
export type ProjectKind = "standard" | "kicad_library";

export interface Progress {
  done: number;
  total: number;
}

export interface ProjectAccess {
  canManage: boolean;
  canManageMembers: boolean;
  editableTabs: Tab[];
  isMember: boolean;
  groups: GroupKind[];
}

/** 專案的健康度（OVR-9）：順利、有風險、落後。 */
export type Health = "on_track" | "at_risk" | "off_track";

/** 專案列表與詳情附帶的總覽資訊（OVR-8 至 OVR-10）。 */
export interface ProjectExtras {
  latestUpdate: { id: string; health: Health; summary: string; createdAt: string; authorName: string | null } | null;
  overdueCount: number;
  nextMilestone: { id: string; title: string; dueDate: string } | null;
  ciStatus: "success" | "failure" | "running" | null;
}

export interface ProjectSummary extends ProjectExtras {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  owner: { id: string; name: string; avatarUrl: string | null } | null;
  startDate: string | null;
  dueDate: string | null;
  visibility: "internal" | "private";
  status: "planning" | "active" | "paused" | "done";
  kind: ProjectKind;
  calendarPushEnabled: boolean;
  archivedAt: string | null;
  tabs: Tab[];
  progress: Partial<Record<"general" | "circuit" | "code", Progress>>;
  access: ProjectAccess;
  /** 我在這個專案最後一次編輯的時間；列表依此由新到舊排（#48）。 */
  myLastEditAt: string | null;
}

export interface Repo {
  id: string;
  category: "circuit" | "code";
  owner: string;
  name: string;
  displayName: string;
  customDisplayName: string | null;
  defaultBranch: string;
  sortOrder: number;
  linked: boolean;
  lastSyncedAt: string | null;
  url: string;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

export interface ProjectDetail extends Omit<ProjectSummary, "owner"> {
  tabSettings: Record<Tab, boolean>;
  members: Member[];
  groups: { kind: GroupKind; memberIds: string[] }[];
  repos: Repo[];
}

export interface WorkItem {
  id: string;
  projectId: string;
  source: "native" | "github";
  tab: Tab;
  repo: { id: string; displayName: string; owner: string; name: string } | null;
  number: number | null;
  url: string | null;
  pending: boolean;
  title: string;
  body: string;
  status: "todo" | "in_progress" | "done" | "open" | "in_review" | "closed";
  isCompleted: boolean;
  priority: "low" | "medium" | "high" | "urgent" | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  assignees: { userId: string | null; githubLogin: string | null; name: string | null; avatarUrl: string | null }[];
  labels: { name: string; color: string | null }[];
}
