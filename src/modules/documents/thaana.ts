// Dhivehi (Thaana) text in PDFs. pdf-lib draws glyphs left to right and does no bidi, so lines are laid
// out here: words go right to left, each Thaana word is drawn cluster by cluster (a letter and its fili)
// from the right, and Latin runs inside Dhivehi sentences — reference numbers, ID numbers, dates — stay
// left to right. Brackets around Latin text in a Dhivehi sentence are placed and mirrored as a reader
// expects, e.g. "(އައިޑީ ކާޑު ނަންބަރު A123456)".
//
// The font is Noto Sans Thaana (SIL Open Font License, bundled) unless the organisation uploaded its own
// Thaana font, such as the Faruma used in government letters.
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { StandardFonts, type PDFDocument, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { safe } from "./letterhead";

const THAANA = /[\u0780-\u07BF]/;
const DV_CHAR = /[\u0600-\u06FF\u0780-\u07BF\uFDF2]/;
const isMark = (c: string) => { const n = c.codePointAt(0)!; return n >= 0x07a6 && n <= 0x07b0; };
const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[" };

export type ThaanaKit = {
  dv: PDFFont; dvBold: PDFFont; latin: PDFFont; latinBold: PDFFont; fakeBold: boolean;
  width(text: string, size: number, bold?: boolean): number;
  wrap(text: string, maxWidth: number, size: number, bold?: boolean): string[];
  /** Draws one line ending at xRight (Dhivehi lines are right-aligned). Returns its width. */
  line(page: PDFPage, text: string, xRight: number, y: number, size: number, o?: { bold?: boolean; color?: RGB; underline?: boolean }): number;
};

export async function thaanaKit(doc: PDFDocument, custom?: Uint8Array | null): Promise<ThaanaKit> {
  doc.registerFontkit(fontkit);
  const dir = path.join(process.cwd(), "src/assets/fonts");
  let dv: PDFFont, dvBold: PDFFont, fakeBold = false;
  try {
    if (!custom) throw new Error("none");
    dv = await doc.embedFont(custom, { subset: true }); dvBold = dv; fakeBold = true;
  } catch {
    dv = await doc.embedFont(await readFile(path.join(dir, "NotoSansThaana-Regular.ttf")), { subset: true });
    dvBold = await doc.embedFont(await readFile(path.join(dir, "NotoSansThaana-Bold.ttf")), { subset: true });
  }
  const latin = await doc.embedFont(StandardFonts.TimesRoman), latinBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const fontFor = (ch: string, bold: boolean) => DV_CHAR.test(ch) ? (bold ? dvBold : dv) : bold ? latinBold : latin;
  const clusters = (w: string) => { const out: string[] = []; for (const ch of w) { if (out.length && isMark(ch)) out[out.length - 1] += ch; else out.push(ch); } return out; };
  const pieceWidth = (p: string, size: number, bold: boolean) => {
    if (DV_CHAR.test(p)) return (bold ? dvBold : dv).widthOfTextAtSize(p, size);
    return (bold ? latinBold : latin).widthOfTextAtSize(safe(p), size);
  };

  // A token is a space-separated word. In a Dhivehi line it becomes pieces drawn right to left.
  type Piece = { text: string; ltr: boolean };
  const pieces = (word: string): Piece[] => {
    if (THAANA.test(word)) return clusters(word).map((c) => ({ text: MIRROR[c] ?? c, ltr: false }));
    // Latin/number word: unbalanced brackets and trailing punctuation belong to the Dhivehi sentence.
    let core = word; const lead: string[] = [], trail: string[] = [];
    const opens = (s: string) => (s.match(/[([]/g) ?? []).length, closes = (s: string) => (s.match(/[)\]]/g) ?? []).length;
    while (core.length > 1 && /^[([]/.test(core) && opens(core) > closes(core)) { lead.push(core[0]!); core = core.slice(1); }
    while (core.length > 1 && (/[.,:;،]$/.test(core) || (/[)\]]$/.test(core) && closes(core) > opens(core)))) { trail.unshift(core.at(-1)!); core = core.slice(0, -1); }
    return [...lead.map((c) => ({ text: MIRROR[c] ?? c, ltr: false })), { text: core, ltr: true }, ...trail.map((c) => ({ text: MIRROR[c] ?? c, ltr: false }))];
  };
  const words = (text: string) => text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const wordWidth = (w: string, size: number, bold: boolean) => pieces(w).reduce((t, p) => t + pieceWidth(p.text, size, bold), 0);
  const space = (size: number) => dv.widthOfTextAtSize(" ", size) || size * 0.28;

  const kit: ThaanaKit = {
    dv, dvBold, latin, latinBold, fakeBold,
    width(text, size, bold = false) { const ws = words(text); return ws.reduce((t, w) => t + wordWidth(w, size, bold), 0) + Math.max(0, ws.length - 1) * space(size); },
    wrap(text, maxWidth, size, bold = false) {
      const out: string[] = [];
      for (const para of text.replace(/\r/g, "").split("\n")) {
        let line = "";
        for (const w of words(para)) {
          const t = line ? `${line} ${w}` : w;
          if (line && kit.width(t, size, bold) > maxWidth) { out.push(line); line = w; } else line = t;
        }
        out.push(line);
      }
      return out;
    },
    line(page, text, xRight, y, size, o = {}) {
      const bold = !!o.bold, color = o.color;
      let x = xRight;
      const ws = words(text);
      // Consecutive Latin words (e.g. "Assistant Council Officer") are kept in their own left-to-right order.
      const groups: string[][] = [];
      for (const w of ws) { const latinOnly = !THAANA.test(w); const last = groups.at(-1); if (latinOnly && last && !THAANA.test(last.at(-1)!)) last.push(w); else groups.push([w]); }
      groups.forEach((g, gi) => {
        if (gi) x -= space(size);
        if (g.length > 1) {
          // A Latin phrase: its first and last words may carry sentence brackets; the middle is plain.
          const first = pieces(g[0]!), last = pieces(g.at(-1)!);
          const leadP = first.filter((p, i) => !p.ltr && i < first.findIndex((q) => q.ltr));
          const trailP = last.filter((p, i) => !p.ltr && i > last.findIndex((q) => q.ltr));
          const core = [first.find((p) => p.ltr)!.text, ...g.slice(1, -1), last.find((p) => p.ltr)!.text].join(" ");
          for (const p of leadP) { const w = pieceWidth(p.text, size, bold); x -= w; draw(page, p.text, x, y, size, bold, color); }
          const w = pieceWidth(core, size, bold); x -= w; draw(page, core, x, y, size, bold, color);
          for (const p of trailP) { const pw = pieceWidth(p.text, size, bold); x -= pw; draw(page, p.text, x, y, size, bold, color); }
          return;
        }
        for (const p of pieces(g[0]!)) { const w = pieceWidth(p.text, size, bold); x -= w; draw(page, p.text, x, y, size, bold, color); }
      });
      if (o.underline) page.drawLine({ start: { x, y: y - size * 0.32 }, end: { x: xRight, y: y - size * 0.32 }, thickness: 0.8, color });
      return xRight - x;
    },
  };
  function draw(page: PDFPage, t: string, x: number, y: number, size: number, bold: boolean, color?: RGB) {
    const dvText = DV_CHAR.test(t);
    const font = dvText ? (bold ? dvBold : dv) : fontFor(t[0] ?? "a", bold);
    const text = dvText ? t : safe(t);
    page.drawText(text, { x, y, size, font, color });
    if (bold && dvText && fakeBold) page.drawText(text, { x: x + size * 0.025, y, size, font, color });
  }
  return kit;
}

// ---------------------------------------------------------------- dates in Dhivehi
export const DV_MONTHS = ["ޖަނަވަރީ", "ފެބުރުއަރީ", "މާރިޗު", "އޭޕްރިލް", "މެއި", "ޖޫން", "ޖުލައި", "އޮގަސްޓު", "ސެޕްޓެމްބަރު", "އޮކްޓޫބަރު", "ނޮވެމްބަރު", "ޑިސެމްބަރު"];
export const DV_HIJRI_MONTHS = ["މުޙައްރަމް", "ޞަފަރު", "ރަބީޢުލްއައްވަލް", "ރަބީޢުލްއާޚިރު", "ޖުމާދަލްއޫލާ", "ޖުމާދަލްއާޚިރާ", "ރަޖަބު", "ޝަޢުބާން", "ރަމަޟާން", "ޝައްވާލް", "ޛުލްޤަޢިދާ", "ޛުލްޙިއްޖާ"];
const pad = (n: number) => String(n).padStart(2, "0");
/** "04 ޑިސެމްބަރު 2026" */
export const dvDate = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${pad(d!)} ${DV_MONTHS[m! - 1]} ${y}`; };
/** "04/12/2026", as dates are written in council tables. */
export const slashDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
/** The Hijri date (Umm al-Qura), moved by `offset` days for local moon sighting: "23 ޖުމާދަލްއާޚިރާ 1448". */
export function dvHijriDate(iso: string, offset = 0) {
  const t = new Date(`${iso}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + offset);
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" }).formatToParts(t);
  const n = (k: string) => Number(parts.find((p) => p.type === k)?.value.replace(/\D/g, ""));
  return `${pad(n("day"))} ${DV_HIJRI_MONTHS[n("month") - 1]} ${n("year")}`;
}
