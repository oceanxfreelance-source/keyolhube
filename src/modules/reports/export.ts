// Report exports: CSV, Excel (.xlsx) and PDF, generated on the server with no external services.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { fmt } from "@/lib/money";
import { xlsx } from "@/lib/xlsx";
import type { Cell, Column, ReportResult } from "./service";

export type Format = "csv" | "xlsx" | "pdf";
const raw = (v: Cell) => (v === null || v === undefined ? "" : String(v));
const shown = (c: Column, v: Cell) => (v === null || v === undefined ? "" : c.kind === "money" ? fmt(String(v)) : c.kind === "percent" ? `${v}%` : String(v));

function table(r: ReportResult) {
  const body = r.rows.map((row) => r.columns.map((c) => row[c.key] ?? null));
  if (r.totals) body.push(r.columns.map((c) => r.totals![c.key] ?? null));
  return body;
}

export function toCsv(r: ReportResult) {
  // Cells that start with =, +, - or @ are prefixed so spreadsheet apps do not run them as formulas.
  const q = (s: string) => { const t = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return "﻿" + [r.columns.map((c) => q(c.label)), ...table(r).map((row) => row.map((v) => q(raw(v))))].map((l) => l.join(",")).join("\r\n") + "\r\n";
}

export function toXlsx(title: string, r: ReportResult) {
  const numeric = r.columns.map((c) => c.kind === "money" || c.kind === "number" || c.kind === "percent");
  return xlsx(title, r.columns.map((c) => c.label), table(r).map((row) => row.map((v, i) => (numeric[i] && v !== null && v !== "" && !isNaN(Number(v)) ? String(v) : v === null ? null : String(v)))), numeric);
}

const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
export async function toPdf(meta: { org: string; title: string; subtitle: string; generated: string; currency: string }, r: ReportResult) {
  const doc = await PDFDocument.create();
  doc.setTitle(meta.title); doc.setProducer("OceanX Procure"); doc.setCreator("OceanX Procure");
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 36, size = 8, rowH = 14; // A4 landscape
  const widths = r.columns.map((c) => (c.kind === "text" ? 2 : 1.2));
  const scale = (W - 2 * M) / widths.reduce((a, b) => a + b, 0);
  const colW = widths.map((w) => w * scale);
  const fit = (s: string, w: number, f = font) => { let t = safe(s); if (f.widthOfTextAtSize(t, size) <= w - 6) return t; while (t && f.widthOfTextAtSize(`${t}..`, size) > w - 6) t = t.slice(0, -1); return `${t}..`; };
  let page = doc.addPage([W, H]), y = H - M, n = 1;
  const header = () => {
    page.drawText(safe(meta.org), { x: M, y, size: 9, font, color: rgb(0.4, 0.4, 0.45) });
    page.drawText(`Page ${n}`, { x: W - M - 40, y, size: 8, font, color: rgb(0.4, 0.4, 0.45) });
    y -= 18; page.drawText(safe(meta.title), { x: M, y, size: 15, font: bold }); y -= 14;
    page.drawText(safe(`${meta.subtitle} · amounts in ${meta.currency} · generated ${meta.generated}`), { x: M, y, size: 8.5, font, color: rgb(0.35, 0.35, 0.4) }); y -= 18;
    page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: rowH, color: rgb(0.93, 0.94, 0.96) });
    let x = M; r.columns.forEach((c, i) => { const t = fit(c.label, colW[i]!, bold); page.drawText(t, { x: c.kind === "text" || c.kind === "date" ? x + 3 : x + colW[i]! - 3 - bold.widthOfTextAtSize(t, size), y, size, font: bold }); x += colW[i]!; });
    y -= rowH;
  };
  header();
  const body = table(r);
  body.forEach((row, ri) => {
    if (y < M + rowH) { page = doc.addPage([W, H]); y = H - M; n++; header(); }
    const isTotal = !!r.totals && ri === body.length - 1;
    if (isTotal) page.drawLine({ start: { x: M, y: y + rowH - 3 }, end: { x: W - M, y: y + rowH - 3 }, thickness: 0.7 });
    let x = M;
    row.forEach((v, i) => { const c = r.columns[i]!, f = isTotal ? bold : font, t = fit(shown(c, v), colW[i]!, f); page.drawText(t, { x: c.kind === "text" || c.kind === "date" ? x + 3 : x + colW[i]! - 3 - f.widthOfTextAtSize(t, size), y, size, font: f }); x += colW[i]!; });
    y -= rowH;
  });
  if (!r.rows.length) { page.drawText("No data for this selection.", { x: M, y, size: 9, font }); y -= rowH; }
  if (r.note) { if (y < M + 20) { page = doc.addPage([W, H]); y = H - M; } page.drawText(safe(r.note), { x: M, y: y - 8, size: 8, font, color: rgb(0.35, 0.35, 0.4) }); }
  return Buffer.from(await doc.save());
}
