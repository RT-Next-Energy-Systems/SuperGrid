// 讀 KiCad S-expression 成樹（ADR 0039）。輸入是 kicadts 正規化後的文字（kicadts 負責 KiCad 各版本與舊格式的解析與升級），
// 這裡只把它變成方便繪圖讀取的陣列樹：每個節點是 [token, ...子項]，字串保留為 string，數字轉成 number。

export type Atom = string | number;
export type SNode = Atom | SNode[];
export type SList = SNode[];

/** 解析一段 S-expression；回傳最上層的節點（通常只有一個）。字串與跳脫字元正確處理，壞檔案不丟例外。 */
export function parseSexpr(src: string): SList[] {
  const root: SList = [];
  const stack: SList[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i]!;
    if (ch === "(") {
      const list: SList = [];
      stack[stack.length - 1]!.push(list);
      stack.push(list);
      i++;
    } else if (ch === ")") {
      if (stack.length > 1) stack.pop();
      i++;
    } else if (ch === '"') {
      let out = "";
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < n) {
          const next = src[i + 1]!;
          out += next === "n" ? "\n" : next;
          i += 2;
        } else out += src[i++];
      }
      i++;
      // 以物件包裝會讓讀取變麻煩；字串與符號在 KiCad 檔裡由位置區分，這裡不需要分開。
      stack[stack.length - 1]!.push(out);
    } else if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") i++;
    else {
      let j = i;
      while (j < n && !" \n\r\t()\"".includes(src[j]!)) j++;
      const word = src.slice(i, j);
      const num = Number(word);
      stack[stack.length - 1]!.push(word !== "" && Number.isFinite(num) && /^[-+]?[\d.]/.test(word) ? num : word);
      i = j;
    }
  }
  return root.filter((x): x is SList => Array.isArray(x));
}

export const tok = (node: SNode | undefined): string | undefined => (Array.isArray(node) && typeof node[0] === "string" ? node[0] : undefined);

/** 第一個符合 token 的子節點。 */
export function child(node: SList | undefined, name: string): SList | undefined {
  if (!node) return undefined;
  for (let k = 1; k < node.length; k++) if (tok(node[k]) === name) return node[k] as SList;
  return undefined;
}

/** 所有符合 token 的子節點。 */
export function children(node: SList | undefined, name: string): SList[] {
  if (!node) return [];
  const out: SList[] = [];
  for (let k = 1; k < node.length; k++) if (tok(node[k]) === name) out.push(node[k] as SList);
  return out;
}

export const num = (v: SNode | undefined, fallback = 0): number => (typeof v === "number" ? v : typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
export const str = (v: SNode | undefined): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** `(name a b c)` 的數值參數。 */
export function nums(node: SList | undefined, count: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < count; k++) out.push(num(node?.[k + 1]));
  return out;
}

/**
 * 布林旗標：KiCad 6 是裸的 `hide`，KiCad 8 起是 `(hide yes)`。
 * 回傳 true 代表節點裡有 `flag`（裸字）或 `(flag yes)`。
 */
export function flag(node: SList | undefined, name: string): boolean {
  if (!node) return false;
  for (let k = 1; k < node.length; k++) {
    const v = node[k];
    if (v === name) return true;
    if (tok(v) === name) {
      const arg = (v as SList)[1];
      return arg === undefined || arg === "yes" || arg === "true";
    }
  }
  return false;
}
