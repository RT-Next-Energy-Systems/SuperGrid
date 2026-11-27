// AI 存取的範圍欄位（ADR 0041、0042）：動作、專案、有效期、知識庫。
// 建立個人 token 與 OAuth 同意頁共用同一套（UX-1：同一種能力只有一套 UI）。
import { useRef, useState } from "react";
import { t } from "../../i18n";
import { G } from "./glyphs";
import { MenuItem, Popover } from "./Popover";
import { Select } from "./Select";
import { button } from "./styles";
import { Switch } from "./Switch";
import { Field } from "./ui";

export type AiMode = "read" | "write" | "delete";
export interface AiScopeValue {
  mode: AiMode;
  projectIds: string[];
  kb: boolean;
  days: string;
}

export function AiScopeFields({
  value,
  onChange,
  projects,
  modes = ["read", "write", "delete"],
  days = ["7", "30", "90", "365"],
  idPrefix,
}: {
  value: AiScopeValue;
  onChange: (value: AiScopeValue) => void;
  projects: { id: string; name: string }[];
  modes?: AiMode[];
  /** null：不顯示有效期（例如調整既有連線的範圍）。 */
  days?: string[] | null;
  idPrefix: string;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const allSelected = projects.length > 0 && projects.every((p) => value.projectIds.includes(p.id));
  const picked =
    value.projectIds.length === 0
      ? t("ai.projects.none")
      : allSelected
        ? t("ai.projects.all")
        : value.projectIds.length === 1
          ? (projects.find((p) => p.id === value.projectIds[0])?.name ?? t("ai.projects.count", { n: 1 }))
          : t("ai.projects.count", { n: value.projectIds.length });

  return (
    <>
      <Field label={t("ai.mode")} htmlFor={`${idPrefix}-mode`}>
        <Select id={`${idPrefix}-mode`} value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as AiMode })}>
          {modes.map((m) => (
            <option key={m} value={m}>
              {t(`ai.mode.${m}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("ai.projects")}>
        <button ref={anchor} type="button" aria-haspopup="menu" aria-expanded={open} className={`${button.sm.secondary} h-9 max-w-56`} onClick={() => setOpen((o) => !o)}>
          <span className="truncate">{picked}</span>
          <G.chevronDown size={14} aria-hidden />
        </button>
      </Field>
      {days && (
        <Field label={t("ai.expires")} htmlFor={`${idPrefix}-days`}>
          <Select id={`${idPrefix}-days`} value={value.days} onChange={(e) => onChange({ ...value, days: e.target.value })}>
            {days.map((d) => (
              <option key={d} value={d}>
                {t("ai.days", { n: d })}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label={t("ai.kb")}>
        <div className="flex h-9 items-center">
          <Switch checked={value.kb} onChange={(kb) => onChange({ ...value, kb })} label={t("ai.kb")} />
        </div>
      </Field>
      <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)} label={t("ai.projects")} width={260}>
        {projects.length > 0 && (
          <div className="mb-1 border-b border-border pb-1">
            <MenuItem
              active={allSelected}
              icon={allSelected ? <G.check size={14} /> : <span />}
              onClick={() => onChange({ ...value, projectIds: allSelected ? [] : projects.map((p) => p.id) })}
            >
              {t("ai.projects.all")}
            </MenuItem>
          </div>
        )}
        {projects.map((p) => {
          const on = value.projectIds.includes(p.id);
          return (
            <MenuItem
              key={p.id}
              active={on}
              icon={on ? <G.check size={14} /> : <span />}
              onClick={() => onChange({ ...value, projectIds: on ? value.projectIds.filter((x) => x !== p.id) : [...value.projectIds, p.id] })}
            >
              {p.name}
            </MenuItem>
          );
        })}
      </Popover>
    </>
  );
}
