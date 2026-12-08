import { Mail, Users } from "lucide-react";
import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listDepartments } from "@/modules/departments/service";
import { listMembers } from "@/modules/members/service";
import { listRoles } from "@/modules/roles/service";
import { Avatar, Badge, Card, EmptyState, formatDate, Notice, StatusBadge } from "@/ui/core";
import { inviteAction, memberStatusAction, revokeInviteAction, updateMemberAction } from "../actions";
import { ConfirmButton, InviteForm, MemberEditForm } from "./MemberForms";

export const metadata = { title: "Members" };

export default async function Members({ params }: { params: Promise<{ org: string }> }) {
  const ctx = await orgPage((await params).org);
  if (!can(ctx, "members.view")) return <Card><EmptyState title="You do not have access to the member list" /></Card>;
  const [{ members, invites }, roles, depts] = await Promise.all([listMembers(ctx), listRoles(ctx), listDepartments(ctx)]);
  const manage = can(ctx, "members.manage") && !ctx.support;
  const canOwner = ctx.roles.some((r) => r.key === "owner");
  const slug = ctx.org.slug;
  const deptName = (id: string | null) => depts.find((d) => d.id === id)?.name;
  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        <Card title={`${members.length} member${members.length === 1 ? "" : "s"}`} pad={false}>
          {members.length === 0 ? <EmptyState icon={<Users size={20} />} title="No members" /> : (
            <ul className="divide-y divide-line">
              {members.map((m) => (
                <li key={m.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar name={m.name} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold flex items-center gap-2">{m.name}{m.userId === ctx.user.id && <Badge tone="neutral">You</Badge>}</div>
                      <div className="text-[12.5px] text-ink-3">{m.email}{m.jobTitle ? ` · ${m.jobTitle}` : ""}{deptName(m.departmentId) ? ` · ${deptName(m.departmentId)}` : ""}</div>
                      <div className="flex flex-wrap gap-1 mt-1.5">{m.roles.map((r) => <Badge key={r.roleId} tone={r.roleKey === "owner" ? "navy" : "blue"}>{r.roleName}</Badge>)}</div>
                    </div>
                    <StatusBadge status={m.status} />
                    {manage && m.userId !== ctx.user.id && (
                      <ConfirmButton className={m.status === "active" ? "btn btn-sm btn-danger" : "btn btn-sm"} label={m.status === "active" ? "Suspend" : "Reactivate"}
                        confirm={m.status === "active" ? `Suspend ${m.name}? They lose access immediately.` : `Reactivate ${m.name}?`}
                        action={memberStatusAction.bind(null, slug, m.id, m.status === "active" ? "suspended" : "active")} />
                    )}
                  </div>
                  {manage && (
                    <details className="mt-2 ml-[46px]">
                      <summary className="text-[12.5px] link cursor-pointer w-fit">Change roles and department</summary>
                      <MemberEditForm action={updateMemberAction.bind(null, slug, m.id)} roles={roles} depts={depts} canOwner={canOwner}
                        member={{ roleIds: m.roles.map((r) => r.roleId), departmentId: m.departmentId, jobTitle: m.jobTitle }} />
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        {invites.length > 0 && (
          <Card title="Open invitations" pad={false}>
            <table className="table">
              <thead><tr><th>Email</th><th>Roles</th><th>Expires</th><th /></tr></thead>
              <tbody>{invites.map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td className="text-[12.5px]">{roles.filter((r) => i.roleIds.includes(r.id)).map((r) => r.name).join(", ")}</td>
                  <td>{i.expired ? <StatusBadge status="expired" /> : formatDate(i.expiresAt, ctx.org.timeZone)}</td>
                  <td className="text-right">{manage && <ConfirmButton label="Revoke" confirm={`Revoke the invitation for ${i.email}?`} action={revokeInviteAction.bind(null, slug, i.id)} />}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
        )}
      </div>
      {manage && (
        <div className="space-y-4">
          <Card title="Invite a member" actions={<Mail size={16} className="text-ink-3" />}>
            <InviteForm action={inviteAction.bind(null, slug)} roles={roles} depts={depts} canOwner={canOwner} />
          </Card>
          <Notice title="Email sending is not set up yet">Copy the invitation link and send it yourself (for example by email or Viber). The person signs up with the invited email address and joins automatically.</Notice>
        </div>
      )}
    </div>
  );
}
