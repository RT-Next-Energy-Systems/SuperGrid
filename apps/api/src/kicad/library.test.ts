import { describe, expect, it } from "vitest";
import { findFootprintFile, findModelFile, footprintSvg, loadSymbolLibrary, parseSymbolLibrary, standaloneSymbol, symbolProperties, symbolSvg } from "./library.js";
import { renderSymbolSvg } from "./render.js";
import { parseSexpr } from "./sexpr.js";

// KiCad 10 格式（version 20251024）：(hide yes)、(show_name no)、in_pos_files 等新語法。
const SYM = `(kicad_symbol_lib
	(version 20251024)
	(generator "kicad_symbol_editor")
	(generator_version "10.0")
	(symbol "R"
		(pin_numbers (hide yes))
		(pin_names (offset 0))
		(exclude_from_sim no)
		(in_bom yes)
		(on_board yes)
		(in_pos_files yes)
		(property "Reference" "R" (at 2.032 0 90) (show_name no) (do_not_autoplace no) (effects (font (size 1.27 1.27))))
		(property "Value" "R" (at 0 0 90) (effects (font (size 1.27 1.27))))
		(property "Footprint" "RTnexen:R_0603" (at 0 0 0) (hide yes) (effects (font (size 1.27 1.27))))
		(property "Description" "Resistor \\"thin\\" (film) <b>" (at 0 0 0) (hide yes) (effects (font (size 1.27 1.27))))
		(symbol "R_0_1"
			(rectangle (start -1.016 -2.54) (end 1.016 2.54) (stroke (width 0.254) (type default)) (fill (type none)))
		)
		(symbol "R_1_1"
			(pin passive line (at 0 3.81 270) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
			(pin passive line (at 0 -3.81 90) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))
		)
		(embedded_fonts no)
	)
	(symbol "R_5%"
		(extends "R")
		(property "Value" "R_5%" (at 0 0 90) (effects (font (size 1.27 1.27))))
	)
	(symbol "U"
		(property "Reference" "U" (at 0 6 0) (effects (font (size 1.27 1.27))))
		(symbol "U_1_1"
			(rectangle (start -5 5) (end 5 -5) (stroke (width 0) (type default)) (fill (type background)))
			(pin input line (at -7.62 2.54 0) (length 2.54) (name "IN" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
			(pin output inverted (at 7.62 2.54 180) (length 2.54) (name "~{OUT}" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))
			(pin input line (at 0 -7.62 90) (length 2.54) (hide yes) (name "HID" (effects (font (size 1.27 1.27)))) (number "9" (effects (font (size 1.27 1.27)))))
		)
		(symbol "U_2_1"
			(pin power_in line (at 0 7.62 270) (length 2.54) (name "VCC" (effects (font (size 1.27 1.27)))) (number "3" (effects (font (size 1.27 1.27)))))
		)
	)
)
`;

describe("loadSymbolLibrary（kicadts，PRJ-12、ADR 0039）", () => {
  const lib = loadSymbolLibrary(SYM);

  it("只列出最上層的符號（子單元不算），讀出屬性、跳脫字元與父符號", () => {
    expect([...lib.symbols.keys()]).toEqual(["R", "R_5%", "U"]);
    expect(lib.symbols.get("R")!.properties.Description).toBe('Resistor "thin" (film) <b>');
    expect(lib.symbols.get("R_5%")!.parent).toBe("R");
  });

  it("衍生符號沿用父符號沒有覆寫的屬性", () => {
    expect(symbolProperties(lib, "R_5%")).toMatchObject({ Value: "R_5%", Footprint: "RTnexen:R_0603" });
  });

  it("符號文字保留所有圖形與腳位（不像 kiutils 會丟掉新版語法）", () => {
    const raw = lib.symbols.get("U")!.raw;
    expect(raw.match(/\(pin /g)?.length).toBe(4);
    expect(raw).toContain("(rectangle");
  });

  it("單一符號檔帶標頭，衍生符號連同父符號", () => {
    const out = standaloneSymbol(lib, "R_5%")!;
    expect(out.startsWith("(kicad_symbol_lib")).toBe(true);
    expect([...parseSymbolLibrary(out).symbols.keys()]).toEqual(["R", "R_5%"]);
    expect(standaloneSymbol(lib, "nope")).toBeNull();
  });

  it("空檔案或壞檔案不會丟例外", () => {
    expect(loadSymbolLibrary("").symbols.size).toBe(0);
    expect(loadSymbolLibrary("(kicad_symbol_lib (symbol").symbols.size).toBe(0);
  });
});

describe("符號 SVG", () => {
  const lib = loadSymbolLibrary(SYM);

  it("畫出圖形、腳位與欄位；參考編號補「?」；隱藏的腳位與屬性不畫", () => {
    const { svg, units } = symbolSvg(lib, "U")!;
    expect(units).toBe(2);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<rect");
    expect(svg).toContain(">IN</text>");
    expect(svg).toContain('<tspan text-decoration="overline">OUT</tspan>');
    expect(svg).toContain(">U?</text>");
    expect(svg).not.toContain("HID");
    expect(svg).not.toContain(">VCC<"); // 第 2 單元
    // 反相腳位畫圓圈
    expect(svg).toMatch(/<circle [^>]*fill="none"/);
  });

  it("多單元：指定單元只畫該單元（加上共用部分）", () => {
    const { svg } = symbolSvg(lib, "U", { unit: 2 })!;
    expect(svg).toContain(">VCC</text>");
    expect(svg).not.toContain(">IN</text>");
  });

  it("衍生符號用父符號的圖形、自己的數值；pin_numbers 隱藏時不畫編號", () => {
    const { svg } = symbolSvg(lib, "R_5%")!;
    expect(svg).toContain(">R_5%</text>");
    expect(svg).toContain("<rect");
    expect(svg).not.toMatch(/>1<\/text>/);
  });

  it("文字一律跳脫，不會產生可執行的內容", () => {
    const [tree] = parseSexpr('(symbol "X" (property "Value" "<script>alert(1)</script>" (at 0 0 0)) (symbol "X_1_1" (text "a&b\\"<img>" (at 0 0 0))))');
    const svg = renderSymbolSvg(tree!, tree!);
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("<img");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("不存在的元件回傳 null", () => {
    expect(symbolSvg(lib, "nope")).toBeNull();
  });
});

describe("封裝 SVG", () => {
  it("新格式：焊墊、絲印、文字；焊墊編號；${REFERENCE} 代換", () => {
    const svg = footprintSvg(`(footprint "QFN" (version 20241229) (generator "pcbnew") (layer "F.Cu")
      (property "Reference" "REF**" (at 0 -3 0) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))
      (property "Value" "QFN" (at 0 3 0) (layer "F.Fab") (hide yes) (effects (font (size 1 1) (thickness 0.15))))
      (fp_line (start -2 -2) (end 2 -2) (stroke (width 0.12) (type solid)) (layer "F.SilkS"))
      (fp_text user "\${REFERENCE}" (at 0 0 0) (layer "F.Fab") (effects (font (size 1 1) (thickness 0.15))))
      (pad "1" smd roundrect (at -1 0) (size 0.5 1) (layers "F.Cu" "F.Paste" "F.Mask") (roundrect_rratio 0.25))
      (pad "2" thru_hole circle (at 1 0) (size 1.5 1.5) (drill 0.8) (layers "*.Cu" "*.Mask")))`)!;
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.match(/<g transform="translate/g)?.length).toBe(2);
    expect(svg).toContain("<line");
    expect(svg.match(/>REF\*\*<\/text>/g)?.length).toBe(2);
    expect(svg).not.toContain(">QFN</text>"); // 隱藏的 Value
    expect(svg).toContain(">1</text>");
  });

  it("舊格式 (module …)（EasyEDA 匯出）也能畫", () => {
    const svg = footprintSvg("(module easyeda2kicad:SOT-323 (layer F.Cu) (tedit 5DC5F6A4)\n (fp_text reference REF** (at 0 -2) (layer F.SilkS) (effects (font (size 1 1) (thickness 0.15))))\n (pad 1 smd rect (at -1 0 90) (size 0.6 0.8) (layers F.Cu F.Paste F.Mask))\n)");
    expect(svg).toContain("translate(-1 0) rotate(-90)");
  });

  it("認不得的內容回傳 null", () => {
    expect(footprintSvg("hello")).toBeNull();
    expect(footprintSvg("")).toBeNull();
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
