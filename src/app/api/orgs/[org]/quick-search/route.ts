import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { listEmployees } from "@/modules/hr/service";

// Employee look-up for the command bar. Same access rules as the employee list.
export async function GET(req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const ctx = await loadOrgContext((await params).org);
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
    if (!q || !ctx.features.has("hr")) return NextResponse.json({ employees: [] });
    const rows = (await listEmployees(ctx, { q, status: "current" }).catch(() => [])).slice(0, 8);
    return NextResponse.json({ employees: rows.map((e) => ({ id: e.id, name: e.fullName, sub: [e.jobTitle, e.department, e.employeeNo].filter(Boolean).join(" · "), photo: e.photoFileId })) }, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
