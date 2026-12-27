import { and, eq, isNull, sql } from "drizzle-orm";
import { ShieldAlert, FlaskConical } from "lucide-react";
import { schema, withTenant } from "@/db";
import { audit } from "@/modules/audit/audit";
import { orgPage } from "@/lib/page";
import { EDITION_LABEL, ORG_TYPE_LABEL } from "@/modules/access/catalog";
import { can, isPlatformStaff, myOrganisations } from "@/modules/access/context";
import { CommandPalette, type Command } from "@/ui/shell/CommandPalette";
import { Splash } from "@/ui/shell/Splash";
import { visibleNav } from "@/modules/access/nav";
import { formatDateTime } from "@/ui/core";
import { Sidebar } from "@/ui/shell/Sidebar";
import { MobileNav, type QuickAction } from "@/ui/shell/MobileNav";
import { MobileTopBar } from "@/ui/shell/MobileTopBar";
import { QuickSheets } from "@/ui/shell/QuickSheets";
import { todayIn } from "@/modules/hr/service";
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
  const nav = visibleNav(ctx).map(({ key, label, path, icon }) => ({ key, label, path, icon }));
  const items = me ? [nav[0]!, { key: "myday", label: "My day", path: "/me", icon: "Sun" }, ...nav.slice(1)] : nav;
  const f = (k: string) => ctx.features.has(k as never), w = !ctx.support;
  const commands: Command[] = [
    ...items.map((i) => ({ label: i.label, href: `${base}${i.path}`, group: "Go to" as const })),
    ...([
      me && ["My day", "/me", "home today", f("hr")],
      me && ["Request leave", "/leave", "holiday vacation sick", f("hr")],
      me && ["Check in or out", "/attendance", "attendance qr clock", f("attendance")],
      me && ["My payslips", "/payroll", "salary pay slip", f("payroll")],
      me && ["My profile and letters", `/employees/${me.id}`, "employment letter certificate", f("hr")],
      ["Add an employee", "/employees/new", "new hire staff", f("hr") && w && can(ctx, "hr.manage")],
      ["Import employees from Excel", "/employees/import", "upload csv xlsx", f("hr") && w && can(ctx, "hr.manage")],
      ["Approve leave", "/leave?tab=approvals", "pending requests", f("hr") && (can(ctx, "leave.approve") || can(ctx, "leave.approve_team"))],
      ["Leave calendar", "/leave?tab=calendar", "who is away", f("hr")],
      ["Prepare payroll", "/payroll", "salary run month", f("payroll") && w && can(ctx, "payroll.prepare")],
      ["Share service charge", "/payroll/service-charge", "tips resort pay", f("payroll") && w && can(ctx, "payroll.prepare")],
      ["Shift roster", "/attendance?tab=roster", "shifts schedule rota", f("attendance")],
      ["Monthly attendance", "/attendance?tab=month", "register timesheet", f("attendance") && can(ctx, "attendance.manage")],
      ["Expiring documents", "/reports/expiring-documents", "work permit visa passport", f("reports") && can(ctx, "reports.view")],
      ["Public holidays", "/settings/leave", "holiday calendar", can(ctx, "leave.manage")],
      ["Invite a user", "/settings/members", "member account", can(ctx, "members.manage") && w],
    ] as ([string, string, string, unknown] | null | false)[]).filter((x): x is [string, string, string, unknown] => !!x && !!x[3])
      .map(([label, path, keywords]) => ({ label, href: `${base}${path}`, group: "Actions" as const, keywords })),
  ];
  const switcherOrgs = orgs.filter((o) => o.status === "active" && o.memberStatus === "active").map((o) => ({ slug: o.slug, name: o.name, typeLabel: ORG_TYPE_LABEL[o.type] }));
  return (
    <div className="h-dvh flex overflow-hidden">
      {!ctx.support && <Splash />}
      <Sidebar base={base} items={items} edition={EDITION_LABEL[ctx.org.type]} />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="max-md:hidden relative z-30 h-16 shrink-0 flex items-center gap-3 px-4 md:px-6 bg-surface/85 backdrop-blur border-b border-line">
          <OrgSwitcher current={{ slug: ctx.org.slug, name: ctx.org.name, typeLabel: ORG_TYPE_LABEL[ctx.org.type] }} orgs={switcherOrgs}
            logoUrl={ctx.org.logoFileId ? `/api/orgs/${ctx.org.slug}/files/${ctx.org.logoFileId}` : null} />
          <div className="flex-1 flex justify-center"><SearchBox /></div>
          <div className="flex items-center gap-0.5">
            {!ctx.support && <NotificationsButton base={base} unread={unread} />}
            <HelpButton />
            <ThemeToggle />
            <UserMenu profileHref={me ? `${base}/employees/${me.id}` : null} name={ctx.user.name} email={ctx.user.email} roles={ctx.support ? "Support access (read-only)" : ctx.roles.map((r) => r.name).join(", ")} platform={!!staff} />
          </div>
        </header>
        <MobileTopBar base={base} items={items} home={me ? "/me" : ""} unread={unread} org={{ slug: ctx.org.slug, name: ctx.org.name, typeLabel: ORG_TYPE_LABEL[ctx.org.type] }} orgs={switcherOrgs}
          logoUrl={ctx.org.logoFileId ? `/api/orgs/${ctx.org.slug}/files/${ctx.org.logoFileId}` : null} profileHref={me ? `/employees/${me.id}` : null} platform={!!staff}
          me={me ? { name: me.name, job: me.job, photo: me.photo } : null} user={{ name: ctx.user.name, email: ctx.user.email, roles: ctx.support ? "Support access (read-only)" : ctx.roles.map((r) => r.name).join(", ") }} />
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
          <div className="max-w-[1360px] mx-auto px-4 md:px-8 pt-4 md:pt-8 pb-28 md:pb-8">{children}</div>
        </main>
        {me && !ctx.support && <QuickSheets slug={ctx.org.slug} base={base} today={todayIn(ctx.org.timeZone)} />}
        <CommandPalette base={base} slug={ctx.org.slug} commands={commands} />
        <MobileNav base={base} items={items.map(({ key, label, path }) => ({ key, label, path }))} myProfile={me ? `/employees/${me.id}` : null}
          quick={me ? ([
            f("attendance") && { label: "Check in or out", path: "/attendance", icon: "checkin" },
            f("hr") && { label: "Request leave", path: "/leave", icon: "leave", sheet: "leave" },
            f("attendance") && { label: "Fix a time", path: "/attendance?tab=corrections", icon: "fix", sheet: "fix" },
            f("payroll") && { label: "My payslips", path: "/payroll", icon: "pay" },
            { label: "Letters", path: "/letters", icon: "letter" },
            (f("attendance") || f("payroll")) && { label: "Overtime or advance", path: "/pay-requests", icon: "money" },
            f("attendance") && { label: "My shifts", path: "/attendance?tab=roster", icon: "shifts" },
          ] as (QuickAction | false)[]).filter((x): x is QuickAction => !!x) : []} />
      </div>
    </div>
  );
}
