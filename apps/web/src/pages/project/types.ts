/** 分頁。library 是 KiCad 元件庫專案才有的「元件庫」分頁（PRJ-12）。 */
export type Tab = "general" | "circuit" | "code" | "mechanical" | "kb" | "library";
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

export interface ProjectSummary {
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
  status: "todo" | "in_progress" | "done" | "open" | "closed";
  isCompleted: boolean;
  priority: "low" | "medium" | "high" | "urgent" | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  assignees: { userId: string | null; githubLogin: string | null; name: string | null; avatarUrl: string | null }[];
  labels: { name: string; color: string | null }[];
}
