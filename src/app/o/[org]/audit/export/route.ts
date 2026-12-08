import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { exportAuditCsv } from "@/modules/audit/queries";

export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const ctx = await loadOrgContext((await params).org);
    const sp = new URL(req.url).searchParams;
    const csv = await exportAuditCsv(ctx, { q: sp.get("q") ?? undefined, action: sp.get("action") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined });
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="audit-${ctx.org.slug}-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
