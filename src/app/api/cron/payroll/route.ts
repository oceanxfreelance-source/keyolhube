import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runAutoPrepare } from "@/modules/payroll/service";

// Daily scheduler (Vercel Cron). Vercel sends "Authorization: Bearer <CRON_SECRET>"; anything else is refused.
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Scheduler is not configured." }, { status: 503 });
  const got = Buffer.from(req.headers.get("authorization") ?? ""), want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const results = await runAutoPrepare();
  return NextResponse.json({ checked: results.length, prepared: results.filter((r) => r.result === "prepared").length, failed: results.filter((r) => r.result.startsWith("failed")).length });
}
