import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { councilLetterPdf } from "@/modules/hr/council-letter";

// The council's Dhivehi service letter. The letter number (from GEMS) is required.
export async function GET(req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    const f = await councilLetterPdf(await loadOrgContext(org), id, new URL(req.url).searchParams.get("ref") ?? "");
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
