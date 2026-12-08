import { and, desc, eq } from "drizzle-orm";
import { Bell } from "lucide-react";
import { schema, withTenant } from "@/db";
import { orgPage } from "@/lib/page";
import { Card, EmptyState, formatDateTime, PageHeader } from "@/ui/core";

export const metadata = { title: "Notifications" };

export default async function Notifications({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const rows = await withTenant(ctx.org.id, ctx.user.id, (tx) => tx.select().from(schema.notifications).where(and(eq(schema.notifications.userId, ctx.user.id))).orderBy(desc(schema.notifications.createdAt)).limit(100));
  return (
    <>
      <PageHeader title="Notifications" description="Approvals, requests and budget alerts will appear here as those modules are added." crumbs={[{ label: "Overview", href: `/o/${ctx.org.slug}` }, { label: "Notifications" }]} />
      <Card pad={false}>
        {rows.length === 0 ? <EmptyState icon={<Bell size={20} />} title="You're all caught up">No notifications yet.</EmptyState> : (
          <ul className="divide-y divide-line">{rows.map((n) => (
            <li key={n.id} className="px-5 py-3"><div className="font-medium">{n.title}</div>{n.body && <div className="text-ink-2 text-[13px]">{n.body}</div>}<div className="text-[12px] text-ink-3 mt-0.5">{formatDateTime(n.createdAt, ctx.org.timeZone)}</div></li>
          ))}</ul>
        )}
      </Card>
    </>
  );
}
