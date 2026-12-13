import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { salesDocPdf } from "@/modules/sales/pdf";

export async function GET(_req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const { bytes, filename } = await salesDocPdf(await loadOrgContext(org), id);
    return new NextResponse(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
