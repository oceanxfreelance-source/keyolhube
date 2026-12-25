import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { serviceChargePdf } from "@/modules/payroll/service-charge";

export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const f = await serviceChargePdf(await loadOrgContext((await params).org), new URL(req.url).searchParams.get("month") ?? "");
    return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
