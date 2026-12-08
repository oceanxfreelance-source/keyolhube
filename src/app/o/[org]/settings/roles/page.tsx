import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { BUSINESS_ONLY, COUNCIL_ONLY } from "@/modules/access/catalog";
import { listRoles, PERMISSION_GROUPS } from "@/modules/roles/service";
import { Badge, Card, EmptyState, Notice } from "@/ui/core";
import { deleteRoleAction, saveRoleAction } from "../actions";
import { ConfirmButton } from "../members/MemberForms";
import { RoleForm } from "./RoleForm";

export const metadata = { title: "Roles & permissions" };

export default async function Roles({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!can(ctx, "members.view")) return <Card><EmptyState title="You do not have access to roles" /></Card>;
  const roles = await listRoles(ctx);
  const manage = can(ctx, "roles.manage") && !ctx.support;
  const slug = ctx.org.slug;
  // Hide permissions the organisation's edition can never use (no VIYA for companies, no POs for councils).
  const never = new Set<string>(ctx.org.type === "council" ? BUSINESS_ONLY : COUNCIL_ONLY);
  const groups = PERMISSION_GROUPS.map(([m, ps]) => [m, ps.filter((p) => !p.feature || !never.has(p.feature)).map((p) => ({ key: p.key, description: p.description, available: !p.feature || ctx.features.has(p.feature) }))] as [string, { key: string; description: string; available: boolean }[]])
    .filter(([, ps]) => ps.length);
  return (
    <div className="space-y-6">
      <Notice>Permissions are checked on the server for every action. Greyed-out permissions belong to modules not in your plan; they take effect if the module is added. Nobody can approve their own request unless you allow it in organisation settings.</Notice>
      {roles.map((r) => (
        <Card key={r.id} title={r.name} description={r.description ?? undefined}
          actions={<div className="flex items-center gap-2">{r.isSystem && <Badge tone="neutral">Built-in</Badge>}<Badge tone="blue">{r.members} member{r.members === 1 ? "" : "s"}</Badge>
            {manage && !r.isSystem && <ConfirmButton className="btn btn-sm btn-danger" label="Delete" confirm={`Delete the role "${r.name}"?`} action={deleteRoleAction.bind(null, slug, r.id)} />}</div>}>
          {r.key === "owner" ? <p className="text-ink-2 text-[13px]">Owners always have every permission. At least one active owner is required.</p> : (
            <details>
              <summary className="link text-[13px] cursor-pointer w-fit">{manage ? "Edit permissions" : "View permissions"} ({r.permissions.length})</summary>
              <div className="mt-4"><RoleForm action={saveRoleAction.bind(null, slug, r.id)} groups={groups} role={r} locked={!manage} /></div>
            </details>
          )}
        </Card>
      ))}
      {manage && <Card title="Create a custom role"><RoleForm action={saveRoleAction.bind(null, slug, null)} groups={groups} /></Card>}
    </div>
  );
}
