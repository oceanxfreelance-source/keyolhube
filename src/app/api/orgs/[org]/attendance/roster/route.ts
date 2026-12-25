import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { rosterPdf } from "@/modules/attendance/roster";

export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const q = new URL(req.url).searchParams;
    const f = await rosterPdf(await loadOrgContext((await params).org), q.get("week") ?? "", q.get("dept") || undefined);
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
