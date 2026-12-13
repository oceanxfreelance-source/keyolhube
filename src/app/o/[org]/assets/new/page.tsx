import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { assetFormOptions } from "@/modules/assets/service";
import { Card, EmptyState, PageHeader } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import { registerAssetAction } from "../actions";
import { assetFields } from "../fields";

export const metadata = { title: "Register asset" };

export default async function NewAsset({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Register an asset" description="A tag number (AST-…) is given automatically. Print it on a label and stick it on the item." crumbs={[{ label: "Asset inventory", href: `${base}/assets` }, { label: "Register" }]} />;
  if (!ctx.features.has("fixed_assets") || !can(ctx, "assets.manage") || ctx.support) return <>{header}<Card><EmptyState title="You cannot register assets" /></Card></>;
  const opts = await assetFormOptions(ctx);
  return (
    <>
      {header}
      <Card><GenericForm idPrefix="asset" cols={2} action={registerAssetAction.bind(null, ctx.org.slug)} submit="Register asset" fields={assetFields(opts, { acquiredOn: new Date().toISOString().slice(0, 10) })} /></Card>
    </>
  );
}
