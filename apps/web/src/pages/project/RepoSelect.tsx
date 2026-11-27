import { Select } from "../../components/app/Select";
import { t } from "../../i18n";
import type { Repo } from "./types";

/** 快速新增任務時選 repo：只有一個 repo 時不需要選，由呼叫端決定要不要顯示。 */
export function RepoSelect({ repos, value, onChange }: { repos: Repo[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select aria-label={t("task.repo")} value={value} onChange={(e) => onChange(e.target.value)} size="sm">
      <option value="">{t("task.repo")}</option>
      {repos.map((r) => (
        <option key={r.id} value={r.id}>
          {r.displayName}
        </option>
      ))}
    </Select>
  );
}
