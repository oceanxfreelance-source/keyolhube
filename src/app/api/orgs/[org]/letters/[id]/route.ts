import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { issuedLetterFile } from "@/modules/hr/letter-requests";

// An issued letter: only for the employee it is about, whoever asked for it, and HR.
export async function GET(_req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    const f = await issuedLetterFile(await loadOrgContext(org), id);
    return new NextResponse(f.content, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${encodeURIComponent(f.name)}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
