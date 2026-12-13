import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { audit } from "@/modules/audit/audit";
import { withTenant } from "@/db";
import { runReport } from "@/modules/reports/service";
import { toCsv, toPdf, toXlsx, type Format } from "@/modules/reports/export";

const TYPES: Record<Format, string> = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };

export async function GET(req: Request, { params }: { params: Promise<{ org: string; key: string }> }) {
  try {
    const { org, key } = await params;
    const url = new URL(req.url);
    const format = url.searchParams.get("format") as Format;
    if (!(format in TYPES)) return NextResponse.json({ error: "Unknown format." }, { status: 400 });
    const ctx = await loadOrgContext(org);
    if (!ctx.permissions.has("reports.export")) return NextResponse.json({ error: "You do not have permission to export reports." }, { status: 403 });
    const { def, result, params: p, yearLabel } = await runReport(ctx, key, { year: url.searchParams.get("year") ?? undefined, from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined });
    const period = def.params.includes("year") ? `Financial year ${yearLabel ?? ""}` : def.params.includes("range") ? `${p.from} to ${p.to}` : "Current position";
    const generated = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: ctx.org.timeZone }).format(new Date());
    const body = format === "csv" ? Buffer.from(toCsv(result), "utf8") : format === "xlsx" ? toXlsx(def.title, result) : await toPdf({ org: ctx.org.name, title: def.title, subtitle: period, generated, currency: ctx.org.baseCurrency }, result);
    await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, action: "report.exported", subjectType: "report", subjectId: null, after: { report: def.key, format, rows: result.rows.length, period }, ...ctx.request }));
    const filename = `${def.key}-${new Date().toISOString().slice(0, 10)}.${format}`;
    return new NextResponse(new Uint8Array(body), { headers: { "content-type": TYPES[format], "content-disposition": `${format === "pdf" ? "inline" : "attachment"}; filename="${filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
