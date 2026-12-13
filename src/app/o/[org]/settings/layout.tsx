import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { salesVisible } from "@/modules/sales/service";
import { PageHeader } from "@/ui/core";
import { SettingsTabs } from "./Tabs";

export default async function SettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}/settings`;
  const tabs = [
    can(ctx, "settings.manage") && { href: "", label: "Organisation" },
    can(ctx, "members.view") && { href: "/members", label: "Members" },
    can(ctx, "members.view") && { href: "/roles", label: "Roles & permissions" },
    can(ctx, "settings.manage") && salesVisible(ctx) && { href: "/tax", label: "Tax" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <>
      <PageHeader title="Settings" description="Organisation profile, financial settings, members and permissions. Every change is recorded in the audit log." crumbs={[{ label: "Overview", href: `/o/${ctx.org.slug}` }, { label: "Settings" }]} />
      <SettingsTabs base={base} tabs={tabs} />
      {children}
    </>
  );
}
