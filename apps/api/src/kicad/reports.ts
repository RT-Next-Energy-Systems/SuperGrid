// CKT-4：解析 KiCad 匯出的 ERC／DRC 報告（.rpt 純文字）。報告由使用者在 push 前自己跑並一起提交，SuperGrid 只讀取。
// 內容是使用者提交的，只當純文字解析，不執行任何東西。

export type ReportKind = "erc" | "drc";
export type Severity = "error" | "warning" | "info";

export interface ReportLocation {
  x: number | null;
  y: number | null;
  text: string;
}

export interface ReportItem {
  rule: string;
  title: string;
  severity: Severity;
  /** ERC：圖紙（Sheet /xxx）；DRC：KiCad 的分段標題（例如「DRC violations」「unconnected pads」）。 */
  section: string | null;
  locations: ReportLocation[];
}

export interface ParsedReport {
  kind: ReportKind;
  name: string;
  createdAt: string | null;
  errors: number;
  warnings: number;
  items: ReportItem[];
  /** 項目超過上限時為 true，只保留前面的項目（計數仍是完整的）。 */
  truncated: boolean;
}

export const MAX_REPORT_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 2000;

/** 檔名（含路徑）是否為 ERC／DRC 報告：基底名稱以 erc 或 drc 開頭、副檔名 .rpt，不分大小寫。 */
export function reportKindOf(path: string): ReportKind | null {
  const base = path.split("/").pop() ?? "";
  const m = /^(erc|drc)[^/]*\.rpt$/i.exec(base);
  return m ? (m[1]!.toLowerCase() as ReportKind) : null;
}

function severityOf(raw: string): Severity | "ignored" {
  const s = raw.toLowerCase();
  if (s === "error") return "error";
  if (s === "warning") return "warning";
  if (s === "info") return "info";
  return "ignored"; // exclusion 等被使用者排除的項目不計
}

export function parseReport(kind: ReportKind, name: string, text: string): ParsedReport {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  let createdAt: string | null = null;
  let section: string | null = null;
  const all: ReportItem[] = [];
  let current: ReportItem | null = null;
  let currentIgnored = false;
  let errors = 0;
  let warnings = 0;

  const flush = () => {
    if (current && !currentIgnored) {
      all.push(current);
      if (current.severity === "error") errors++;
      else if (current.severity === "warning") warnings++;
    }
    current = null;
    currentIgnored = false;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!createdAt) {
      const erc = /^ERC report \(([^,)]+)/.exec(line);
      const drc = /^\*\* Created on (.+?) \*\*$/.exec(line);
      const found = erc?.[1] ?? drc?.[1];
      if (found) createdAt = found.trim();
    }

    const sheet = /^\*{5}\s+(.+)$/.exec(line);
    if (sheet) {
      flush();
      section = sheet[1]!.trim();
      continue;
    }
    const drcSection = /^\*\* Found \d+ (.+?) \*\*$/.exec(line);
    if (drcSection) {
      flush();
      section = drcSection[1]!.trim();
      continue;
    }
    if (/^\s*\*\*/.test(line)) {
      // 「** ERC messages」「** Ignored checks」「** End of Report」等結尾區塊。
      flush();
      continue;
    }

    const head = /^\[([^\]]+)\]:\s*(.*)$/.exec(line);
    if (head) {
      flush();
      current = { rule: head[1]!, title: head[2]!, severity: "error", section, locations: [] };
      continue;
    }
    if (!current) continue;

    const sev = /^\s*;\s*(?:Severity:\s*)?(\w+)/i.exec(line);
    if (sev) {
      const s = severityOf(sev[1]!);
      if (s === "ignored") currentIgnored = true;
      else current.severity = s;
      continue;
    }
    const loc = /^\s*@\(\s*(-?[\d.]+)\s*mm,\s*(-?[\d.]+)\s*mm\):\s*(.*)$/.exec(line);
    if (loc) {
      current.locations.push({ x: Number(loc[1]), y: Number(loc[2]), text: loc[3]! });
      continue;
    }
    const extra = line.trim();
    if (extra) current.locations.push({ x: null, y: null, text: extra });
  }
  flush();

  return {
    kind,
    name,
    createdAt,
    errors,
    warnings,
    items: all.slice(0, MAX_ITEMS),
    truncated: all.length > MAX_ITEMS,
  };
}
