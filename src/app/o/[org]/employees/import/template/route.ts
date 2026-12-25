import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { requireFeature, requireWrite } from "@/modules/access/guards";
import { importTemplate } from "@/modules/hr/import";

export async function GET(_req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const ctx = await loadOrgContext((await params).org);
    requireFeature(ctx, "hr"); requireWrite(ctx, "hr.manage");
    const t = importTemplate();
    return new NextResponse(new Uint8Array(t.bytes), { headers: { "content-type": t.type, "content-disposition": `attachment; filename="${t.filename}"`, "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
