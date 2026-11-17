import { describe, expect, it } from "vitest";
import { findFootprintFile, findModelFile, footprintBoard, parseSymbolLibrary, standaloneSymbol, symbolExtent, symbolProperties, symbolSchematic } from "./library.js";

const SYM = `(kicad_symbol_lib
	(version 20251024)
	(generator "kicad_symbol_editor")
	(symbol "R"
		(property "Reference" "R" (at 0 0 0))
		(property "Value" "R" (at 0 0 0))
		(property "Footprint" "RTnexen:R_0603" (at 0 0 0))
		(property "Description" "Resistor \\"thin\\" (film)" (at 0 0 0))
		(symbol "R_0_1" (rectangle (start -1 -2) (end 1 2)))
	)
	(symbol "R_5%"
		(extends "R")
		(property "Value" "R_5%" (at 0 0 0))
	)
)
`;

describe("parseSymbolLibrary（PRJ-12）", () => {
  const lib = parseSymbolLibrary(SYM);

  it("只列出最上層的符號（子單元不算），並讀出屬性與跳脫字元", () => {
    expect([...lib.symbols.keys()]).toEqual(["R", "R_5%"]);
    expect(lib.symbols.get("R")!.properties.Description).toBe('Resistor "thin" (film)');
    expect(lib.symbols.get("R_5%")!.parent).toBe("R");
  });

  it("衍生符號沿用父符號沒有覆寫的屬性", () => {
    expect(symbolProperties(lib, "R_5%")).toMatchObject({ Value: "R_5%", Footprint: "RTnexen:R_0603" });
  });

  it("單一符號檔帶標頭，衍生符號連同父符號；括號平衡", () => {
    const out = standaloneSymbol(lib, "R_5%")!;
    expect(out.startsWith("(kicad_symbol_lib")).toBe(true);
    expect(out).toContain('(symbol "R"');
    expect(out).toContain('(symbol "R_5%"');
    expect(out.indexOf('(symbol "R"')).toBeLessThan(out.indexOf('(symbol "R_5%"'));
    const reparsed = parseSymbolLibrary(out);
    expect([...reparsed.symbols.keys()]).toEqual(["R", "R_5%"]);
    expect(standaloneSymbol(lib, "nope")).toBeNull();
  });

  it("最小原理圖：符號放進 lib_symbols（衍生符號連父符號），再放一個實例，參考編號補「?」", () => {
    const sch = symbolSchematic(lib, "R_5%")!;
    expect(sch.startsWith("(kicad_sch")).toBe(true);
    expect(sch).toMatch(/\(paper "User" \d+ \d+\)/);
    expect(sch).toContain('(lib_id "R_5%")');
    expect(sch).toContain('(property "Reference" "R?"');
    expect(sch.indexOf('(symbol "R"')).toBeLessThan(sch.indexOf('(symbol "R_5%"'));
    // 括號平衡：整份只有一個最上層表達式。
    let depth = 0;
    let top = 0;
    let inString = false;
    for (let i = 0; i < sch.length; i++) {
      const ch = sch[i]!;
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "(") depth++;
      else if (ch === ")" && --depth === 0) top++;
    }
    expect({ depth, top }).toEqual({ depth: 0, top: 1 });
    expect(symbolSchematic(lib, "nope")).toBeNull();
  });

  it("空檔案或壞檔案不會丟例外", () => {
    expect(parseSymbolLibrary("").symbols.size).toBe(0);
    expect(parseSymbolLibrary("(kicad_symbol_lib (symbol").symbols.size).toBe(0);
  });
});

describe("footprintBoard", () => {
  it("新格式：包進 kicad_pcb，加上位置，頁面大小隨封裝大小", () => {
    const pcb = footprintBoard('(footprint "QFN"\n\t(version 1)\n\t(pad "1" smd rect (at -10 -10) (size 1 1))\n\t(pad "2" smd rect (at 10 10) (size 1 1))\n)')!;
    expect(pcb.startsWith("(kicad_pcb")).toBe(true);
    expect(pcb).toContain('(footprint "QFN"');
    expect(pcb).toContain("(at 15 15)");
    expect(pcb).toContain('(paper "User" 30 30)');
    expect(pcb).toContain('(44 "Edge.Cuts" user)');
  });

  it("舊格式 (module …)：名稱加引號、轉成 footprint", () => {
    const pcb = footprintBoard("(module easyeda2kicad:SOT-323 (layer F.Cu) (tedit 5DC5F6A4)\n\t(attr through_hole)\n)")!;
    expect(pcb).toContain('(footprint "easyeda2kicad:SOT-323"');
    expect(pcb).toContain("(layer F.Cu) (tedit 5DC5F6A4)");
  });

  it("認不得的內容回傳 null", () => {
    expect(footprintBoard("hello")).toBeNull();
    expect(footprintBoard("")).toBeNull();
  });
});

describe("symbolExtent", () => {
  it("取腳位與線條座標的範圍，不含 property 欄位位置", () => {
    const ext = symbolExtent([
      '(symbol "X" (property "Reference" "U" (at -99 -99 0)) (symbol "X_0_1" (rectangle (start -2 -3) (end 2 3))) (symbol "X_1_1" (pin input line (at -5 0 0) (length 3))))',
    ]);
    expect(ext).toEqual({ minX: -5, maxX: 2, minY: -3, maxY: 3 });
  });
});

describe("封裝與 3D 模型的對應", () => {
  const paths = ["Footprint.pretty/LQFP-48_STM.kicad_mod", "3dmodels/LQFP-48_STM.step", "3dmodels/Other.step", "3dmodels/Other.wrl", "3dmodels/Big.STP"];

  it("以 Footprint 屬性（庫名:封裝）找 .kicad_mod，不分大小寫", () => {
    expect(findFootprintFile(paths, "RTnexen:lqfp-48_stm")).toBe("Footprint.pretty/LQFP-48_STM.kicad_mod");
    expect(findFootprintFile(paths, "RTnexen:missing")).toBeNull();
    expect(findFootprintFile(paths, undefined)).toBeNull();
  });

  it("以封裝的 (model ...) 檔名找模型；同名有 WRL 時優先 WRL（載入快）", () => {
    expect(findModelFile('(model "${RTNEXEN_3DMODELS}/LQFP-48_STM.step"', paths)).toBe("3dmodels/LQFP-48_STM.step");
    expect(findModelFile('(model "${KIPRJMOD}/3dmodels/Other.step"', paths)).toBe("3dmodels/Other.wrl");
    expect(findModelFile('(model "C:\\models\\Big.stp"', paths)).toBe("3dmodels/Big.STP");
    expect(findModelFile("(no model here)", paths)).toBeNull();
    expect(findModelFile('(model "x/Nope.step"', paths)).toBeNull();
  });

  it("不會把清單以外的路徑當成模型（路徑跳脫無效）", () => {
    expect(findModelFile('(model "../../etc/passwd"', paths)).toBeNull();
  });
});

describe("loadSymbolLibrary（kiutils，ADR 0038）", () => {
  it("與自寫解析器得到相同的元件、父符號與屬性（kiutils 不可用時自動退回，結果仍一致）", async () => {
    const { loadSymbolLibrary } = await import("./library.js");
    const lib = await loadSymbolLibrary(SYM);
    expect([...lib.symbols.keys()]).toEqual(["R", "R_5%"]);
    expect(lib.symbols.get("R")!.properties.Description).toBe('Resistor "thin" (film)');
    expect(lib.symbols.get("R_5%")!.parent).toBe("R");
    expect(symbolProperties(lib, "R_5%")).toMatchObject({ Value: "R_5%", Footprint: "RTnexen:R_0603" });
    expect(symbolSchematic(lib, "R_5%")).toContain('(lib_id "R_5%")');
    expect((await loadSymbolLibrary("")).symbols.size).toBe(0);
    // 符號文字是原檔逐字內容，不經 kiutils 重新輸出（否則新版語法的腳位會遺失）。
    expect(lib.symbols.get("R")!.raw).toContain("(rectangle (start -1 -2) (end 1 2))");
  });
});
