// Git 樹狀圖的分欄排版（GIT-1、ADR 0006）。後端計算，前端只負責繪製。
//
// 輸入：提交（新到舊）。輸出：每列的節點欄位，以及該列頂端與底端各欄位「正在等待」的 SHA。
// 前端繪製方式：對底端每個欄位 j（等待 s），若 s 是本列節點的父提交，從節點畫到 (下一列, j)；
// 否則從頂端等待 s 的欄位 k 直線延伸到 (下一列, j)。
// 預設分支的第一父提交鏈固定在第 0 欄（對應 design.md 的 lane-1）。

export interface GraphCommit {
  sha: string;
  parents: string[];
}

export interface GraphRow {
  sha: string;
  lane: number;
  /** 本列頂端，各欄位等待的 SHA（null 表示空欄）。 */
  lanesIn: (string | null)[];
  /** 本列底端，各欄位等待的 SHA。 */
  lanesOut: (string | null)[];
}

/** 去掉尾端的空欄，回傳新陣列（slice 本身就是複本，不必先展開）。 */
function trimTrailing(lanes: (string | null)[]) {
  let end = lanes.length;
  while (end > 0 && lanes[end - 1] === null) end--;
  return lanes.slice(0, end);
}

/** 依預設分支的第一父提交鏈，回傳必須放在第 0 欄的 SHA 集合。 */
export function mainline(commits: GraphCommit[], tipSha: string | null): Set<string> {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const out = new Set<string>();
  let cur = tipSha ? bySha.get(tipSha) : undefined;
  while (cur && !out.has(cur.sha)) {
    out.add(cur.sha);
    cur = cur.parents[0] ? bySha.get(cur.parents[0]) : undefined;
  }
  return out;
}

/**
 * 拓撲排序：子提交一定排在父提交之前，其餘盡量維持原順序（新到舊）。
 * 時間戳相同或被改寫（rebase、時鐘偏差）時，單看時間會讓父提交排在子提交前面，
 * 主線的欄位就會在那一列斷掉。
 */
export function topoOrder(commits: GraphCommit[]): GraphCommit[] {
  const index = new Map(commits.map((c, i) => [c.sha, i]));
  const pending = commits.map(() => 0);
  for (const c of commits) {
    for (const p of new Set(c.parents)) {
      const pi = index.get(p);
      if (pi !== undefined) pending[pi]!++;
    }
  }
  // 以原始索引為優先序的最小堆積。
  const heap: number[] = [];
  const push = (v: number) => {
    heap.push(v);
    for (let i = heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (heap[up]! <= heap[i]!) break;
      [heap[up], heap[i]] = [heap[i]!, heap[up]!];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]! < heap[m]!) m = l;
        if (r < heap.length && heap[r]! < heap[m]!) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  pending.forEach((n, i) => n === 0 && push(i));
  const out: GraphCommit[] = [];
  const done = new Set<number>();
  while (heap.length > 0) {
    const i = pop();
    done.add(i);
    const c = commits[i]!;
    out.push(c);
    for (const p of new Set(c.parents)) {
      const pi = index.get(p);
      if (pi !== undefined && --pending[pi]! === 0) push(pi);
    }
  }
  // 理論上不會有環；保險起見把剩下的照原順序補上。
  commits.forEach((c, i) => done.has(i) || out.push(c));
  return out;
}

export function layoutGraph(input: GraphCommit[], mainTip: string | null = null): GraphRow[] {
  const commits = topoOrder(input);
  const main = mainline(commits, mainTip);
  const known = new Set(commits.map((c) => c.sha));
  // 第 0 欄保留給主線：主線最新提交出現之前，第 0 欄就在等它。
  const lanes: (string | null)[] = mainTip && known.has(mainTip) ? [mainTip] : [null];
  const rows: GraphRow[] = [];
  // 本列頂端等於上一列底端（中間沒有改動 lanes），共用同一個陣列：排版結果會被快取，少存一半的欄位陣列。
  // 回傳的列不會被修改（只序列化成 JSON）。
  let prevOut = trimTrailing(lanes);

  const freeLane = (preferZero: boolean) => {
    if (preferZero && lanes[0] === null) return 0;
    for (let i = 1; i < lanes.length; i++) if (lanes[i] === null) return i;
    if (!preferZero && lanes[0] === null && !mainTip) return 0;
    lanes.push(null);
    return lanes.length - 1;
  };

  for (const commit of commits) {
    const lanesIn = prevOut;
    const isMain = main.has(commit.sha);

    // 找出所有等待此提交的欄位；第一個（主線則為第 0 欄）成為節點欄位，其餘在此合流後關閉。
    const waiting: number[] = [];
    lanes.forEach((s, i) => s === commit.sha && waiting.push(i));
    let lane: number;
    if (waiting.length > 0) {
      lane = isMain && waiting.includes(0) ? 0 : waiting[0]!;
      for (const i of waiting) if (i !== lane) lanes[i] = null;
    } else {
      lane = freeLane(isMain);
    }

    // 第一父提交延續節點欄位；其他父提交若已有欄位在等就合流，否則開新欄位。
    const parents = commit.parents.filter((p) => known.has(p));
    lanes[lane] = parents[0] ?? null;
    // 主線的第一父提交一定在第 0 欄；若節點不在第 0 欄（理論上不會發生），維持原欄。
    for (const parent of parents.slice(1)) {
      if (lanes.includes(parent)) continue;
      const slot = freeLane(false);
      lanes[slot] = parent;
    }
    // 若第一父提交已經有其他欄位在等，避免兩條線同時等同一個父提交：保留較小的欄位。
    if (parents[0]) {
      const dupes: number[] = [];
      lanes.forEach((s, i) => s === parents[0] && dupes.push(i));
      if (dupes.length > 1) {
        const keep = main.has(parents[0]) && dupes.includes(0) ? 0 : Math.min(...dupes);
        for (const i of dupes) if (i !== keep) lanes[i] = null;
      }
    }

    prevOut = trimTrailing(lanes);
    rows.push({ sha: commit.sha, lane, lanesIn, lanesOut: prevOut });
  }
  return rows;
}

/** 依分支篩選（GIT-2）：只保留從 tip 可達的提交，維持原順序。 */
export function reachableFrom(commits: GraphCommit[], tipSha: string): GraphCommit[] {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const seen = new Set<string>();
  const stack = [tipSha];
  while (stack.length > 0) {
    const sha = stack.pop()!;
    if (seen.has(sha)) continue;
    const c = bySha.get(sha);
    if (!c) continue;
    seen.add(sha);
    stack.push(...c.parents);
  }
  return commits.filter((c) => seen.has(c.sha));
}
