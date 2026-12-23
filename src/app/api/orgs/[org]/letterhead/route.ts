import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { letterheadDoc, GREY } from "@/modules/documents/letterhead";

// A sample page, so the office can check its letterhead before printing real documents.
export async function GET(_req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const ctx = await loadOrgContext((await params).org);
    const s = await letterheadDoc(ctx, { title: "Letterhead sample" });
    s.center("SAMPLE DOCUMENT", 13); s.y -= 26;
    for (const line of ["This page shows how your letterhead appears on salary sheets, letters to the bank,", "pension schedules and payslips. If the image looks too small or is cut off, upload a", "wider image (about 2000 pixels wide works well)."]) { s.text(line, s.M, 10); s.y -= 15; }
    s.y -= 10; s.text(`Generated ${new Date().toISOString().slice(0, 10)} by OceanX HR`, s.M, 8.5, s.font, GREY);
    return new NextResponse(new Uint8Array(await s.doc.save()), { headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="letterhead-sample.pdf"', "cache-control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
