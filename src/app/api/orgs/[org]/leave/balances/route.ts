import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { leaveBalancesFile } from "@/modules/attendance/documents";

export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const y = Number(new URL(req.url).searchParams.get("year")) || new Date().getUTCFullYear();
    const f = await leaveBalancesFile(await loadOrgContext((await params).org), Math.min(2100, Math.max(2000, y)));
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": f.type, "content-disposition": `attachment; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
