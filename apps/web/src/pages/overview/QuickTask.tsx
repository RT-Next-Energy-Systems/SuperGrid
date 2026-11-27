// 快速新增任務（OVR-6）：先選專案與分頁，再用專案頁同一份任務表單（WorkItemForm，UX-1）。
// 表單與 Markdown 編輯器很重，打開抽屜才載入。
import { lazy, Suspense, useState } from "react";
import { Select } from "../../components/app/Select";
import { Drawer, Field, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { useApi } from "../../lib/use-api";
import type { ProjectDetail, ProjectSummary } from "../project/types";

const WorkItemForm = lazy(() => import("../project/WorkItems").then((m) => ({ default: m.WorkItemForm })));
type ListTab = "general" | "circuit" | "code";
const LIST_TABS: ListTab[] = ["general", "circuit", "code"];

function QuickTaskBody({ projects, onDone, onDirtyChange }: { projects: ProjectSummary[]; onDone: () => Promise<void>; onDirtyChange: (dirty: boolean) => void }) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [tabChoice, setTab] = useState<ListTab | "">("");
  const { state } = useApi<ProjectDetail>(projectId ? `/projects/${projectId}` : null);
  const detail = state.status === "ready" ? state.data : null;
  const tabs = detail ? LIST_TABS.filter((tb) => (detail.tabs as string[]).includes(tb) && detail.access.editableTabs.includes(tb)) : [];
  const tab = tabChoice && tabs.includes(tabChoice) ? tabChoice : (tabs[0] ?? "general");
  return (
    <div className="flex flex-col gap-4">
      <Field label={t("task.project")} htmlFor="quick-project">
        <Select
          id="quick-project"
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            setTab("");
            onDirtyChange(false);
          }}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      {tabs.length > 1 && (
        <Field label={t("overview.quick.tab")} htmlFor="quick-tab">
          <Select id="quick-tab" value={tab} onChange={(e) => setTab(e.target.value as ListTab)}>
            {tabs.map((tb) => (
              <option key={tb} value={tb}>
                {t(`tab.${tb}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {state.status === "loading" && <Skeleton rows={5} height="h-9" />}
      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} />}
      {detail && tabs.length === 0 && <p className="text-sm text-muted-foreground">{t("overview.quick.noTab")}</p>}
      {detail && tabs.length > 0 && (
        <Suspense fallback={<Skeleton rows={5} height="h-9" />}>
          <WorkItemForm
            key={`${detail.id}:${tab}`}
            project={detail}
            tab={tab}
            repos={detail.repos.filter((r) => r.category === tab)}
            editable
            onDirtyChange={onDirtyChange}
            onDone={async () => {
              onDirtyChange(false);
              await onDone();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export function QuickTaskDrawer({ open, projects, onClose, onCreated }: { open: boolean; projects: ProjectSummary[]; onClose: () => void; onCreated: () => Promise<void> }) {
  const [dirty, setDirty] = useState(false);
  const close = () => {
    setDirty(false);
    onClose();
  };
  return (
    <Drawer open={open} title={t("task.new")} dirty={dirty} onClose={close}>
      <QuickTaskBody
        projects={projects}
        onDirtyChange={setDirty}
        onDone={async () => {
          close();
          await onCreated();
        }}
      />
    </Drawer>
  );
}
