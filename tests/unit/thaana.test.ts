import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { dvDate, dvHijriDate, slashDate, thaanaKit } from "@/modules/documents/thaana";

describe("Dhivehi dates", () => {
  it("writes Gregorian dates with Dhivehi month names", () => {
    expect(dvDate("2026-12-04")).toBe("04 ޑިސެމްބަރު 2026");
    expect(dvDate("2007-01-02")).toBe("02 ޖަނަވަރީ 2007");
    expect(slashDate("2024-03-26")).toBe("26/03/2024");
  });
  it("gives the Maldives Hijri date one day behind Umm al-Qura by default", () => {
    // A council letter dated 4 December 2026 carries 23 Jumada al-Akhira 1448.
    expect(dvHijriDate("2026-12-04", -1)).toBe("23 ޖުމާދަލްއާޚިރާ 1448");
    expect(dvHijriDate("2026-12-04", 0)).toBe("24 ޖުމާދަލްއާޚިރާ 1448");
  });
});

describe("Thaana layout", () => {
  it("wraps by width and keeps every word", async () => {
    const k = await thaanaKit(await PDFDocument.create());
    const text = "ކައުންސިލްގެ އިދާރާގެ ލިޔުންތައް ތައްޔާރުކުރުމާއި ފައިލުކުރުން (A000001) 26/03/2024";
    const lines = k.wrap(text, 120, 11);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe(text);
    for (const l of lines) expect(k.width(l, 11)).toBeLessThanOrEqual(120 + 1e-6 + (l.includes(" ") ? 0 : 999));
  });
  it("draws right-aligned lines ending at the given edge", async () => {
    const doc = await PDFDocument.create(); const k = await thaanaKit(doc); const page = doc.addPage();
    const w = k.line(page, "ނަންބަރު: (XX)000-AS/INDIV/2026/1", 500, 700, 11);
    expect(w).toBeCloseTo(k.width("ނަންބަރު: (XX)000-AS/INDIV/2026/1", 11), 3);
  });
});
