import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Building2, Plus } from "lucide-react";
import { userPage } from "@/lib/page";
import { EDITION_LABEL, ORG_TYPE_LABEL } from "@/modules/access/catalog";
import { isPlatformStaff, myOrganisations } from "@/modules/access/context";
import { Badge, Notice, StatusBadge } from "@/ui/core";
import { ThemeToggle, UserMenu } from "@/ui/shell/HeaderControls";

export const metadata = { title: "Your organisations" };

export default async function Start({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const user = await userPage("/start");
  const { notice } = await searchParams;
  const [orgs, staff] = await Promise.all([myOrganisations(user.id), isPlatformStaff(user.id)]);
  const usable = orgs.filter((o) => o.status === "active" && o.memberStatus === "active");
  if (usable.length === 1 && !notice && !staff) redirect(`/o/${usable[0]!.slug}`);
  return (
    <div className="min-h-dvh">
      <header className="h-14 bg-surface border-b border-line flex items-center justify-between px-6">
        <div className="flex items-center gap-2.5"><span className="size-7 rounded-md bg-accent grid place-items-center text-white font-bold text-[13px]">OX</span><span className="font-semibold">OceanX Procure</span></div>
        <div className="flex items-center gap-1"><ThemeToggle /><UserMenu name={user.name} email={user.email} roles="" platform={!!staff} /></div>
      </header>
      <main className="max-w-2xl mx-auto px-6 py-12">
        <h1 className="text-[22px] font-semibold tracking-tight">Your organisations</h1>
        <p className="text-ink-2 mt-1">Choose where to work, or create a new organisation.</p>
        {notice && <div className="mt-5"><Notice tone="amber">{notice}</Notice></div>}
        <div className="mt-6 card divide-y divide-line">
          {orgs.length === 0 && <div className="p-6 text-ink-2">You are not a member of any organisation yet. Create one, or open the invitation link your administrator sent you.</div>}
          {orgs.map((o) => {
            const ok = o.status === "active" && o.memberStatus === "active";
            const row = (
              <div className="flex items-center gap-3 p-4">
                <span className="size-10 rounded-md bg-surface-2 grid place-items-center text-ink-2"><Building2 size={18} /></span>
                <div className="flex-1 min-w-0"><div className="font-semibold truncate">{o.name}</div><div className="text-[12.5px] text-ink-3">{ORG_TYPE_LABEL[o.type]} · {EDITION_LABEL[o.type]}</div></div>
                {o.isDemo && <Badge tone="blue">Demo</Badge>}
                {!ok ? <StatusBadge status="suspended" label={o.status !== "active" ? "Organisation suspended" : "Access suspended"} /> : <ArrowRight size={16} className="text-ink-3" />}
              </div>
            );
            return ok ? <Link key={o.id} href={`/o/${o.slug}`} className="block hover:bg-surface-2">{row}</Link> : <div key={o.id} className="opacity-60">{row}</div>;
          })}
        </div>
        <div className="mt-4 flex gap-2">
          <Link href="/start/new" className="btn btn-primary"><Plus size={15} /> Create organisation</Link>
          {staff && <Link href="/platform" className="btn">Platform administration</Link>}
        </div>
      </main>
    </div>
  );
}
