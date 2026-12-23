import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { payrollFile } from "@/modules/payroll/service";
import { allPayslipsPdf, bankLetterPdf, pensionSchedulePdf, salarySheetPdf, transferSheetXlsx } from "@/modules/payroll/documents";

const DOCS = { "salary-sheet": salarySheetPdf, pension: pensionSchedulePdf, payslips: allPayslipsPdf } as const;
const noStore = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export async function GET(req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    const q = new URL(req.url).searchParams;
    const ctx = await loadOrgContext(org);
    const doc = q.get("doc"), bank = q.get("bank");
    if (doc === "bank-letter") {
      const f = await bankLetterPdf(ctx, id, bank);
      return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, ...noStore } });
    }
    if (doc === "transfer") {
      const f = await transferSheetXlsx(ctx, id, bank);
      return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${f.filename}"`, ...noStore } });
    }
    if (doc) {
      if (!(doc in DOCS)) return NextResponse.json({ error: "Unknown document." }, { status: 400 });
      const f = await DOCS[doc as keyof typeof DOCS](ctx, id);
      return new NextResponse(new Uint8Array(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, ...noStore } });
    }
    const kind = q.get("file");
    if (kind !== "bank" && kind !== "pension" && kind !== "register") return NextResponse.json({ error: "Unknown file." }, { status: 400 });
    const f = await payrollFile(ctx, id, kind);
    return new NextResponse("\uFEFF" + f.body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${f.filename}"`, ...noStore } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
