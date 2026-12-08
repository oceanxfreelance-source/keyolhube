// Purchase request state machine and approval-route selection (pure logic, unit tested).
import { cmp } from "@/lib/money";
import type { RequestStatus, WorkflowConditions } from "@/db/schema";

/** Allowed status changes. Anything not listed is refused. */
export const TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  draft: ["awaiting_approval", "approved", "cancelled"],
  submitted: ["awaiting_approval", "cancelled"],
  under_review: ["awaiting_approval", "cancelled"],
  awaiting_approval: ["approved", "rejected", "changes_requested", "cancelled"],
  changes_requested: ["awaiting_approval", "approved", "cancelled"],
  approved: ["in_procurement", "cancelled"],
  rejected: [],
  sent_to_procurement: ["in_procurement", "cancelled"],
  in_procurement: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};
export function canTransition(from: RequestStatus, to: RequestStatus) {
  return TRANSITIONS[from].includes(to);
}
export const EDITABLE: RequestStatus[] = ["draft", "changes_requested"];

export type RequestFacts = { amount: string; departmentId: string | null; activityCodeId: string | null; projectId: string | null; category: string | null; priority: string; budgetException: boolean };
export type WorkflowLike = { id: string; priority: number; active: boolean; conditions: WorkflowConditions; createdAt?: Date };

export function matches(c: WorkflowConditions, r: RequestFacts): boolean {
  if (c.minAmount && cmp(r.amount, c.minAmount) < 0) return false;
  if (c.maxAmount && cmp(r.amount, c.maxAmount) >= 0) return false;
  if (c.departmentIds?.length && (!r.departmentId || !c.departmentIds.includes(r.departmentId))) return false;
  if (c.activityCodeIds?.length && (!r.activityCodeId || !c.activityCodeIds.includes(r.activityCodeId))) return false;
  if (c.projectIds?.length && (!r.projectId || !c.projectIds.includes(r.projectId))) return false;
  if (c.categories?.length && (!r.category || !c.categories.map((x) => x.toLowerCase()).includes(r.category.toLowerCase()))) return false;
  if (c.priorities?.length && !c.priorities.includes(r.priority)) return false;
  if (c.budgetExceptionOnly && !r.budgetException) return false;
  return true;
}

/** The first active workflow (lowest priority number, then oldest) whose conditions match. */
export function pickWorkflow<T extends WorkflowLike>(workflows: T[], r: RequestFacts): T | null {
  return [...workflows].filter((w) => w.active).sort((a, b) => a.priority - b.priority || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0)).find((w) => matches(w.conditions, r)) ?? null;
}

/**
 * Who actually gets an approval task: delegations applied, the requester removed unless self-approval
 * is allowed. Returns the final list with the delegation source for each.
 */
export function resolveApprovers(candidates: string[], opts: { requesterMemberId: string; allowSelfApproval: boolean; delegations: { from: string; to: string }[] }) {
  const out: { memberId: string; viaDelegationFrom: string | null }[] = [];
  for (const c of [...new Set(candidates)]) {
    const d = opts.delegations.find((x) => x.from === c);
    const target = d ? d.to : c;
    if (!opts.allowSelfApproval && target === opts.requesterMemberId) continue;
    if (!out.some((o) => o.memberId === target)) out.push({ memberId: target, viaDelegationFrom: d ? c : null });
  }
  return out;
}

/** After a decision: is the step complete, and with what outcome? */
export function stepOutcome(mode: "any" | "all", statuses: string[]): "pending" | "approved" {
  if (mode === "any") return statuses.includes("approved") ? "approved" : "pending";
  const live = statuses.filter((s) => s !== "superseded");
  return live.length > 0 && live.every((s) => s === "approved") ? "approved" : "pending";
}

export const STATUS_LABEL: Record<RequestStatus, string> = {
  draft: "Draft", submitted: "Submitted", under_review: "Under review", awaiting_approval: "Awaiting approval", changes_requested: "Changes requested",
  approved: "Approved", rejected: "Rejected", sent_to_procurement: "Sent to procurement", in_procurement: "In procurement", completed: "Completed", cancelled: "Cancelled",
};
