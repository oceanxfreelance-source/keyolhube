import Link from "next/link";
import { ilike, or } from "drizzle-orm";
import { Search } from "lucide-react";
import { schema, withTenant } from "@/db";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { eq } from "drizzle-orm";

export const metadata = { title: "Search" };

export default async function SearchPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ q?: string }> }) {
  const ctx = await orgPage((await params).org);
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const base = `/o/${ctx.org.slug}`;
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const res = q ? await withTenant(ctx.org.id, ctx.user.id, async (tx) => ({
    departments: await tx.select().from(schema.departments).where(or(ilike(schema.departments.name, like), ilike(schema.departments.code, like))).limit(20),
    members: can(ctx, "members.view") ? await tx.select({ id: schema.organisationMembers.id, name: schema.users.name, email: schema.users.email }).from(schema.organisationMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.organisationMembers.userId)).where(or(ilike(schema.users.name, like), ilike(schema.users.email, like))).limit(20) : [],
  })) : { departments: [], members: [] };
  const total = res.departments.length + res.members.length;
  return (
    <>
      <PageHeader title={q ? `Results for “${q}”` : "Search"} description="Searches what you have access to in this organisation. More record types are added as modules are built." />
      {!q || total === 0 ? <Card><EmptyState icon={<Search size={20} />} title={q ? "No results" : "Type in the search box above"} /></Card> : (
        <div className="space-y-6">
          {res.members.length > 0 && <Card title="Members" pad={false}><ul className="divide-y divide-line">{res.members.map((m) => <li key={m.id} className="px-5 py-2.5"><Link className="link" href={`${base}/settings/members`}>{m.name}</Link> <span className="text-ink-3 text-[12.5px]">{m.email}</span></li>)}</ul></Card>}
          {res.departments.length > 0 && <Card title="Departments" pad={false}><ul className="divide-y divide-line">{res.departments.map((d) => <li key={d.id} className="px-5 py-2.5"><Link className="link" href={`${base}/departments`}>{d.code} · {d.name}</Link></li>)}</ul></Card>}
        </div>
      )}
    </>
  );
}
