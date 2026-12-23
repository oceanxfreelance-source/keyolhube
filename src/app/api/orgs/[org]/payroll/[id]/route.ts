import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { payrollFile } from "@/modules/payroll/service";

export async function GET(req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    const kind = new URL(req.url).searchParams.get("file");
    if (kind !== "bank" && kind !== "pension" && kind !== "register") return NextResponse.json({ error: "Unknown file." }, { status: 400 });
    const f = await payrollFile(await loadOrgContext(org), id, kind);
    return new NextResponse("\uFEFF" + f.body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
