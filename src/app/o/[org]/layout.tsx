import { and, eq, isNull, sql } from "drizzle-orm";
import { ShieldAlert, FlaskConical } from "lucide-react";
import { schema, withTenant } from "@/db";
import { audit } from "@/modules/audit/audit";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, ORG_TYPE_LABEL } from "@/modules/access/catalog";
import { isPlatformStaff, myOrganisations } from "@/modules/access/context";
import { visibleNav } from "@/modules/access/nav";
import { formatDateTime } from "@/ui/core";
import { Sidebar } from "@/ui/shell/Sidebar";
import { MobileNav } from "@/ui/shell/MobileNav";
import { myEmployee } from "@/modules/hr/service";
import { HelpButton, NotificationsButton, OrgSwitcher, SearchBox, ThemeToggle, UserMenu } from "@/ui/shell/HeaderControls";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const ctx = await orgPage(slug);
  const base = `/o/${ctx.org.slug}`;
  // Support access is logged where the organisation's administrators can see it.
  if (ctx.support) await withTenant(ctx.org.id, ctx.user.id, (tx) => audit(tx, { orgId: ctx.org.id, actorUserId: ctx.user.id, actorKind: "platform_staff", action: "support.viewed", subjectType: "support_access_grant", subjectId: ctx.support!.grantId, ...ctx.request }));
  const [orgs, staff, unread, me] = await Promise.all([
    myOrganisations(ctx.user.id),
    isPlatformStaff(ctx.user.id),
    ctx.support ? Promise.resolve(0) : withTenant(ctx.org.id, ctx.user.id, async (tx) =>
      Number((await tx.select({ n: sql<number>`count(*)` }).from(schema.notifications).where(and(eq(schema.notifications.userId, ctx.user.id), isNull(schema.notifications.readAt))))[0]?.n ?? 0)),
    ctx.support ? Promise.resolve(null) : myEmployee(ctx),
  ]);
  const items = visibleNav(ctx).map(({ key, label, path, icon }) => ({ key, label, path, icon }));
  const switcherOrgs = orgs.filter((o) => o.status === "active" && o.memberStatus === "active").map((o) => ({ slug: o.slug, name: o.name, typeLabel: ORG_TYPE_LABEL[o.type] }));
  return (
    <div className="h-dvh flex overflow-hidden">
      <Sidebar base={base} items={items} edition={EDITION_LABEL[ctx.org.type]} />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="relative z-30 h-16 shrink-0 flex items-center gap-3 px-4 md:px-6 bg-surface/85 backdrop-blur border-b border-line">
          <OrgSwitcher current={{ slug: ctx.org.slug, name: ctx.org.name, typeLabel: ORG_TYPE_LABEL[ctx.org.type] }} orgs={switcherOrgs}
            logoUrl={ctx.org.logoFileId ? `/api/orgs/${ctx.org.slug}/files/${ctx.org.logoFileId}` : null} />
          <div className="flex-1 flex justify-center"><SearchBox base={base} /></div>
          <div className="flex items-center gap-0.5">
            {!ctx.support && <NotificationsButton base={base} unread={unread} />}
            <HelpButton />
            <ThemeToggle />
            <UserMenu profileHref={me ? `${base}/employees/${me.id}` : null} name={ctx.user.name} email={ctx.user.email} roles={ctx.support ? "Support access (read-only)" : ctx.roles.map((r) => r.name).join(", ")} platform={!!staff} />
          </div>
        </header>
        {ctx.support && (
          <div className="flex items-center gap-2 px-6 py-2 bg-warning-soft text-warning text-[13px] font-medium" role="status">
            <ShieldAlert size={15} /> OceanX support access, read-only, until {formatDateTime(ctx.support.expiresAt, ctx.org.timeZone)}. Every view is recorded in this organisation&apos;s audit log.
          </div>
        )}
        {ctx.org.isDemo && (
          <div className="flex items-center gap-2 px-6 py-1.5 bg-info-soft text-info text-[12.5px] font-medium" role="status">
            <FlaskConical size={14} /> Demonstration organisation. All names and figures are sample data, not real customer information.
          </div>
        )}
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-[1360px] mx-auto px-4 md:px-8 pt-6 md:pt-8 pb-28 md:pb-8">{children}</div>
        </main>
        <MobileNav base={base} items={items.map(({ key, label, path }) => ({ key, label, path }))} myProfile={me ? `/employees/${me.id}` : null} />
      </div>
    </div>
  );
}
