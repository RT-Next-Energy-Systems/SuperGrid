import { describe, expect, it } from "vitest";
import { parseReport, reportKindOf } from "./reports.js";

// KiCad 的 ERC 報告格式（CKT-4）。
const ERC = `ERC report (2026-11-19T18:35:47, Encoding UTF8)
Report includes: Errors, Warnings

***** Sheet /
[pin_not_connected]: Pin not connected
    ; error
    @(97.155 mm, 74.295 mm): Hierarchical Sheet Pin 'Power_In'
[pin_to_pin]: Pins of type A and B are connected
    ; warning
    @(182.245 mm, 102.87 mm): Symbol Q3 Pin 5 [D, Unspecified, Line]
    @(182.245 mm, 100.33 mm): Symbol Q3 Pin 6 [D, Unspecified, Line]
[lib_symbol_issues]: Excluded one
    ; exclusion
    @(1 mm, 2 mm): Symbol X

***** Sheet /DCDC/
[power_pin_not_driven]: Input Power pin not driven by any Output Power pins
    ; error
    @(10 mm, -20.5 mm): Symbol U1 Pin 2 [VIN, Power input, Line]


 ** ERC messages: 3  Errors 2  Warnings 1


 ** Ignored checks:
    - Global label only appears once in the schematic
`;

const DRC = `** Drc report for board.kicad_pcb **
** Created on 2026-11-20T10:00:00 **

** Found 2 DRC violations **
[clearance]: Clearance violation (netclass 'Default' clearance 0.2 mm; actual 0.1 mm)
    Rule: netclass 'Default'; Severity: error
    @(50.1 mm, 60.2 mm): Track [GND] on F.Cu, length 2 mm
    @(50.3 mm, 60.2 mm): Pad 1 [VCC] of R1 on F.Cu
[silk_overlap]: Silkscreen overlap
    ; warning
    @(1 mm, 1 mm): Text on F.Silkscreen

** Found 1 unconnected pads **
[unconnected_items]: Missing connection between items
    ; error
    @(5 mm, 5 mm): PTH pad 1 [GND] of J1

** Found 0 Footprint errors **

** End of Report **
`;

describe("reportKindOf (CKT-4)", () => {
  it("recognises ERC and DRC reports by file name", () => {
    expect(reportKindOf("ERC.rpt")).toBe("erc");
    expect(reportKindOf("reports/drc-latest.RPT")).toBe("drc");
    expect(reportKindOf("board.rpt")).toBeNull();
    expect(reportKindOf("ERC.rpt.bak")).toBeNull();
  });
});

describe("parseReport (CKT-4)", () => {
  it("parses ERC items, sheets, severities and locations", () => {
    const r = parseReport("erc", "ERC.rpt", ERC);
    expect(r.createdAt).toBe("2026-11-19T18:35:47");
    expect(r.errors).toBe(2);
    expect(r.warnings).toBe(1);
    expect(r.items).toHaveLength(3); // 被排除的項目不計
    expect(r.items[0]).toMatchObject({ rule: "pin_not_connected", severity: "error", section: "Sheet /" });
    expect(r.items[1]!.locations).toHaveLength(2);
    expect(r.items[2]).toMatchObject({ section: "Sheet /DCDC/", locations: [{ x: 10, y: -20.5 }] });
  });

  it("parses DRC items with the 'Severity:' form and sections", () => {
    const r = parseReport("drc", "DRC.rpt", DRC);
    expect(r.createdAt).toBe("2026-11-20T10:00:00");
    expect(r.errors).toBe(2);
    expect(r.warnings).toBe(1);
    expect(r.items.map((i) => i.section)).toEqual(["DRC violations", "DRC violations", "unconnected pads"]);
    expect(r.items[0]!.locations.some((l) => l.x === null && l.text.startsWith("Rule:"))).toBe(true);
  });

  it("handles CRLF, BOM and empty input", () => {
    expect(parseReport("erc", "e.rpt", `﻿${ERC.replace(/\n/g, "\r\n")}`).errors).toBe(2);
    expect(parseReport("drc", "d.rpt", "")).toMatchObject({ errors: 0, warnings: 0, items: [] });
  });
});
