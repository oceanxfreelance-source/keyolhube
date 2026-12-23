import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { attendanceSummaryFile } from "@/modules/attendance/documents";

export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const q = new URL(req.url).searchParams;
    const f = await attendanceSummaryFile(await loadOrgContext((await params).org), q.get("month") ?? "", q.get("format") === "pdf" ? "pdf" : "xlsx");
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": f.type, "content-disposition": `${f.type === "application/pdf" ? "inline" : "attachment"}; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
