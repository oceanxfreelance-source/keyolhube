import { orgPage } from "@/lib/page";
import { can } from "@/modules/access/context";
import { listRoles } from "@/modules/roles/service";
import { listWorkflows, memberDirectory, previewRoute } from "@/modules/requests/service";
import { m } from "@/lib/money";
import { ActionButton } from "@/ui/ConfirmButton";
import { Badge, Card, EmptyState, Notice, PageHeader } from "@/ui/core";
import { deleteWorkflowAction, saveWorkflowAction } from "../../requests/actions";
import { requestOptions } from "../../requests/options";
import { WorkflowForm, type WorkflowValue } from "./WorkflowForm";

export const metadata = { title: "Approval workflows" };
const ASSIGNEE: Record<string, string> = { department_head: "Department head", budget_owner: "Budget owner", role: "Role", members: "Specific people" };

export default async function Workflows({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await orgPage((await params).org);
  const sp = await searchParams;
  const base = `/o/${ctx.org.slug}`;
  const header = <PageHeader title="Approval workflows" description="Decide who approves which purchase requests. The first active workflow whose conditions match is used; if none match, the department head approves."
    crumbs={[{ label: "My approvals", href: `${base}/approvals` }, { label: "Workflows" }]} />;
  if (!can(ctx, "approval_workflows.manage") || !ctx.features.has("approvals")) return <>{header}<Card><EmptyState title="You cannot manage approval workflows" /></Card></>;
  const [wfs, people, roles, opts] = await Promise.all([listWorkflows(ctx), memberDirectory(ctx), listRoles(ctx), requestOptions(ctx)]);
  const members = people.map((p) => ({ value: p.id, label: p.name }));
  const roleOpts = roles.map((r) => ({ value: r.id, label: r.name }));
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "removed member";
  const roleOf = (id: string) => roles.find((r) => r.id === id)?.name ?? "removed role";
  let preview: { tested: boolean; name?: string } = { tested: false };
  let previewErr = "";
  if (sp.amount) {
    try { m(sp.amount.replace(/,/g, ""));
      const w = await previewRoute(ctx, { amount: sp.amount.replace(/,/g, ""), departmentId: sp.dept || null, activityCodeId: sp.code || null, category: sp.category || null, priority: sp.priority || "normal", budgetException: sp.exception === "on" });
      preview = { tested: true, name: w?.name };
    } catch { previewErr = "Enter a valid amount."; }
  }
  const blank: WorkflowValue = { name: "", description: "", priority: String((wfs.at(-1)?.priority ?? 0) + 10), active: true, minAmount: "", maxAmount: "", departmentIds: [], activityCodeIds: [], categories: [], priorities: [], budgetExceptionOnly: false, steps: [{ name: "Department head", mode: "any", type: "department_head", memberIds: [], roleId: "" }] };
  const shared = { members, roles: roleOpts, departments: opts.departments, codes: opts.codes };
  return (
    <>
      {header}
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-4">
          {wfs.length === 0 && <Notice title="No workflows yet">Every request currently goes to the head of its department (or to the owners if there is none). Add a workflow to route by amount, department, activity code or priority.</Notice>}
          {wfs.map((w) => {
            const c = w.conditions;
            const conds = [c.minAmount && `from ${c.minAmount}`, c.maxAmount && `below ${c.maxAmount}`, c.departmentIds?.length && `${c.departmentIds.length} department(s)`, c.activityCodeIds?.length && `${c.activityCodeIds.length} activity code(s)`, c.categories?.length && `categories: ${c.categories.join(", ")}`, c.priorities?.length && `priority: ${c.priorities.join(", ")}`, c.budgetExceptionOnly && "budget exceptions only"].filter(Boolean);
            return (
              <Card key={w.id} title={`${w.priority}. ${w.name}`} actions={<div className="flex items-center gap-2">{w.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}{!ctx.support && <ActionButton label="Delete" confirm="Delete this workflow? If requests used it, it will be deactivated instead." action={deleteWorkflowAction.bind(null, ctx.org.slug, w.id)} />}</div>}>
                <p className="text-[13px] text-ink-2 mb-2">Applies to: {conds.length ? conds.join(" · ") : "all requests"}</p>
                <ol className="flex flex-wrap items-center gap-2 text-[13px] mb-3">{w.steps.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-2">{i > 0 && <span className="text-ink-3">→</span>}<span className="rounded-md border border-line px-2 py-1"><b>{s.name}</b>: {ASSIGNEE[s.assignee.type]}{s.assignee.type === "role" ? ` (${roleOf(s.assignee.roleId)})` : s.assignee.type === "members" ? ` (${s.assignee.memberIds.map(nameOf).join(", ")}${s.mode === "all" ? ", all" : ""})` : ""}</span></li>))}</ol>
                {!ctx.support && <details><summary className="cursor-pointer text-[13px] link">Edit</summary><div className="mt-4">
                  <WorkflowForm idPrefix={`w${w.id.slice(0, 6)}`} submit="Save workflow" action={saveWorkflowAction.bind(null, ctx.org.slug, w.id)} {...shared}
                    initial={{ name: w.name, description: w.description ?? "", priority: String(w.priority), active: w.active, minAmount: c.minAmount ?? "", maxAmount: c.maxAmount ?? "", departmentIds: c.departmentIds ?? [], activityCodeIds: c.activityCodeIds ?? [], categories: c.categories ?? [], priorities: c.priorities ?? [], budgetExceptionOnly: !!c.budgetExceptionOnly,
                      steps: w.steps.map((s) => ({ name: s.name, mode: s.mode, type: s.assignee.type, memberIds: s.assignee.type === "members" ? s.assignee.memberIds : [], roleId: s.assignee.type === "role" ? s.assignee.roleId : "" })) }} />
                </div></details>}
              </Card>);
          })}
          {!ctx.support && <Card title="New workflow"><WorkflowForm idPrefix="wnew" submit="Create workflow" action={saveWorkflowAction.bind(null, ctx.org.slug, null)} initial={blank} {...shared} /></Card>}
        </div>
        <Card title="Test a route" description="See which workflow a request would use.">
          <form method="get" className="space-y-3">
            <div><label className="text-[13px] font-medium" htmlFor="t-amt">Amount</label><input id="t-amt" name="amount" defaultValue={sp.amount} className="input num mt-1" inputMode="decimal" /></div>
            {opts.departments.length > 0 && <div><label className="text-[13px] font-medium" htmlFor="t-dep">Department</label><select id="t-dep" name="dept" defaultValue={sp.dept} className="input mt-1"><option value="">Any</option>{opts.departments.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>}
            {opts.codes.length > 0 && <div><label className="text-[13px] font-medium" htmlFor="t-code">Activity code</label><select id="t-code" name="code" defaultValue={sp.code} className="input mt-1"><option value="">Any</option>{opts.codes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>}
            <div><label className="text-[13px] font-medium" htmlFor="t-cat">Category</label><input id="t-cat" name="category" defaultValue={sp.category} className="input mt-1" /></div>
            <div><label className="text-[13px] font-medium" htmlFor="t-pri">Priority</label><select id="t-pri" name="priority" defaultValue={sp.priority ?? "normal"} className="input mt-1">{["low", "normal", "high", "urgent"].map((x) => <option key={x}>{x}</option>)}</select></div>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="exception" defaultChecked={sp.exception === "on"} /> Over budget</label>
            <button className="btn">Test</button>
          </form>
          {previewErr && <p className="text-danger text-[13px] mt-3">{previewErr}</p>}
          {preview.tested && <div className="mt-3"><Notice tone={preview.name ? "green" : "blue"}>{preview.name ? <>Would use <b>{preview.name}</b>.</> : "No workflow matches, so the department head would approve."}</Notice></div>}
        </Card>
      </div>
    </>
  );
}
