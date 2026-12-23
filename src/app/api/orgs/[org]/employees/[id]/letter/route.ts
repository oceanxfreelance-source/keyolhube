import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { employmentLetterPdf, type LetterPurpose } from "@/modules/hr/letters";

export async function GET(req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    const q = new URL(req.url).searchParams;
    const f = await employmentLetterPdf(await loadOrgContext(org), id, q.get("purpose") as LetterPurpose, q.get("to"));
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
