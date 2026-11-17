// 特殊專案的種類（PRJ-11、ADR 0037）。
// 特殊專案只能由程式新增種類（在這裡登記）；人類使用者只能把一般專案轉成某個特殊專案，轉換之後不能再修改專案設定。
// 未來要新增種類：在 PROJECT_KINDS 加一個鍵、在這裡登記，再加上它自己的 route 與介面，不需要改一般專案的程式。
import type { ProjectKind } from "../db/schema.js";

export type SpecialKind = Exclude<ProjectKind, "standard">;

export interface SpecialKindDef {
  /** 這種特殊專案專用的 repo：轉換時自動綁定，也只有這個 repo 可以用（專案不能有其他 repo）。 */
  repo: { owner: string; name: string; category: "circuit" | "code" };
}

export const SPECIAL_KINDS: Record<SpecialKind, SpecialKindDef> = {
  // RTnexen 的 KiCad 元件庫：預覽符號、封裝與 3D 模型（ADR 0037）。
  kicad_library: { repo: { owner: "RT-Next-Energy-Systems", name: "RTnexen_Kicad_Library", category: "circuit" } },
};

export const isSpecialKind = (kind: string): kind is SpecialKind => kind in SPECIAL_KINDS;
