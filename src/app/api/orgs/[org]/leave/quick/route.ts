import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { leaveFormOptions, listHolidays, supervisorInfo, todayIn } from "@/modules/hr/service";

// Everything the quick "Request leave" panel needs, for the signed-in employee only.
export async function GET(_req: Request, { params }: { params: Promise<{ org: string }> }) {
  try {
    const ctx = await loadOrgContext((await params).org);
    if (!ctx.features.has("hr")) return NextResponse.json({ error: "Leave is not part of your plan." }, { status: 404 });
    const opts = await leaveFormOptions(ctx);
    if (!opts.me) return NextResponse.json({ error: "Your user account is not linked to an employee record. Ask HR to link it." }, { status: 404 });
    const today = todayIn(ctx.org.timeZone), y = Number(today.slice(0, 4));
    const [sv, h1, h2] = await Promise.all([supervisorInfo(ctx, opts.me.id), listHolidays(ctx, y), listHolidays(ctx, y + 1)]);
    const bal = new Map(opts.balances.map((b) => [b.typeId, b]));
    const types = opts.types.filter((t) => !t.gender || !opts.me!.gender || t.gender === opts.me!.gender).map((t) => {
      const b = bal.get(t.id);
      return { id: t.id, name: t.name, document: t.requiresDocument, remaining: b?.remaining ?? null, pending: b?.pending ?? 0, total: b ? b.entitled + b.adjusted : 0, taken: b?.taken ?? 0, eligible: b ? b.eligible : true, reason: b?.reason ?? null };
    });
    return NextResponse.json({
      today, types, holidays: [...h1, ...h2].map((h) => ({ date: h.holidayDate, name: h.name })),
      approver: sv.approver.kind === "supervisor" ? `${sv.approver.name}, your supervisor` : "HR",
    }, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
