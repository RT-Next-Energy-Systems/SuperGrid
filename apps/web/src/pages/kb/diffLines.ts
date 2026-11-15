// 版本 Diff（KB-45）：逐行比對版本快照與目前內容。自行實作 LCS，不引入套件；超大文件退回「是否出現在另一邊」的集合比對，避免卡住介面。

export type DiffKind = "same" | "add" | "del";

export interface DiffRow {
  kind: DiffKind;
  /** 快照那一側的文字（「還原後會新增」的行只有這一側）。 */
  snapshot: string | null;
  /** 目前內容那一側的文字（「還原後會移除」的行只有這一側）。 */
  current: string | null;
}

/** 動態規劃的格數上限（約 16 MB 的 Uint32Array 以內）。 */
const MAX_CELLS = 4_000_000;

export function diffLines(snapshot: string[], current: string[]): DiffRow[] {
  const n = snapshot.length;
  const m = current.length;
  // 先去掉頭尾相同的行，LCS 只算中間，常見的小幅修改幾乎零成本。
  let head = 0;
  while (head < n && head < m && snapshot[head] === current[head]) head++;
  let tail = 0;
  while (tail < n - head && tail < m - head && snapshot[n - 1 - tail] === current[m - 1 - tail]) tail++;
  const a = snapshot.slice(head, n - tail);
  const b = current.slice(head, m - tail);

  const rows: DiffRow[] = [];
  for (let i = 0; i < head; i++) rows.push({ kind: "same", snapshot: snapshot[i]!, current: current[i]! });
  rows.push(...middle(a, b));
  for (let i = tail; i > 0; i--) rows.push({ kind: "same", snapshot: snapshot[n - i]!, current: current[m - i]! });
  return rows;
}

function middle(a: string[], b: string[]): DiffRow[] {
  if (a.length === 0) return b.map((t) => ({ kind: "del" as const, snapshot: null, current: t }));
  if (b.length === 0) return a.map((t) => ({ kind: "add" as const, snapshot: t, current: null }));
  if ((a.length + 1) * (b.length + 1) > MAX_CELLS) {
    // 太大：不做對齊，只標出「只出現在一邊」的行。
    const inB = new Set(b);
    const inA = new Set(a);
    return [
      ...a.map((t) => ({ kind: inB.has(t) ? ("same" as const) : ("add" as const), snapshot: t, current: inB.has(t) ? t : null })),
      ...b.filter((t) => !inA.has(t)).map((t) => ({ kind: "del" as const, snapshot: null, current: t })),
    ];
  }
  const w = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ kind: "same", snapshot: a[i]!, current: b[j]! });
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) {
      rows.push({ kind: "add", snapshot: a[i]!, current: null });
      i++;
    } else {
      rows.push({ kind: "del", snapshot: null, current: b[j]! });
      j++;
    }
  }
  while (i < a.length) rows.push({ kind: "add", snapshot: a[i++]!, current: null });
  while (j < b.length) rows.push({ kind: "del", snapshot: null, current: b[j++]! });
  return rows;
}

export function diffStats(rows: DiffRow[]) {
  return { added: rows.filter((r) => r.kind === "add").length, removed: rows.filter((r) => r.kind === "del").length };
}
