import { orgPage } from "@/lib/page";
import { EDITION_LABEL, FEATURES, ORG_TYPE_LABEL } from "@/modules/access/catalog";
import { can } from "@/modules/access/context";
import { getSettings } from "@/modules/organisations/service";
import { Badge, Card, EmptyState, Notice } from "@/ui/core";
import { saveProfileAction, saveSettingsAction, uploadLogoAction } from "./actions";
import { FinancialForm, LogoForm, ProfileForm } from "./OrgForms";

export const metadata = { title: "Organisation settings" };

export default async function OrgSettings({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!can(ctx, "settings.manage")) return <Card><EmptyState title="Only administrators can change organisation settings" /></Card>;
  const { org, settings } = await getSettings(ctx);
  const ro = !!ctx.support;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title="Organisation profile"><ProfileForm action={saveProfileAction.bind(null, ctx.org.slug)} org={org} readOnly={ro} /></Card>
        <Card title="Year and payroll" description="The financial year is used for reports; payroll approval applies to every payroll run."><FinancialForm action={saveSettingsAction.bind(null, ctx.org.slug)} s={settings} readOnly={ro} council={ctx.org.type === "council"} owner={ctx.roles.some((r) => r.key === "owner")} /></Card>
      </div>
      <div className="space-y-6">
        <Card title="Logo">
          {org.logoFileId && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/orgs/${ctx.org.slug}/files/${org.logoFileId}`} alt="Organisation logo" className="h-16 mb-4 object-contain" />
          )}
          {!ro && <LogoForm action={uploadLogoAction.bind(null, ctx.org.slug)} />}
        </Card>
        <Card title="Edition and plan">
          <dl className="grid grid-cols-2 gap-y-2 text-[13px]">
            <dt className="text-ink-3">Organisation type</dt><dd className="font-medium">{ORG_TYPE_LABEL[ctx.org.type]}</dd>
            <dt className="text-ink-3">Edition</dt><dd className="font-medium">{EDITION_LABEL[ctx.org.type]}</dd>
            <dt className="text-ink-3">Plan</dt><dd className="font-medium">{ctx.planName}</dd>
          </dl>
          <div className="flex flex-wrap gap-1.5 mt-4">{[...ctx.features].map((f) => <Badge key={f} tone="blue">{FEATURES[f]}</Badge>)}</div>
          <div className="mt-4"><Notice>The organisation type and plan are managed by OceanX. Contact support to change them.</Notice></div>
        </Card>
      </div>
    </div>
  );
}
