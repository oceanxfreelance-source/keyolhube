// The budget engine's arithmetic, kept pure so it can be tested exhaustively.
// Formulas (docs/ARCHITECTURE.md §7):
//   allocation  = original + revisions + supplementary + transfers in − transfers out
//   commitment  = approved purchases − amounts already recognised as expenditure (never negative)
//   available   = allocation − commitment − expenditure
//   unpaid      = expenditure − paid
import { add, cmp, m, max, sub } from "@/lib/money";
import type { LedgerType } from "@/db/schema";

export type Entry = { entryType: LedgerType; amount: string };
export type Balance = { allocation: string; commitment: string; expenditure: string; paid: string; unpaid: string; available: string; requested: string; uncommittedAfterRequests: string };

export function balanceFromLedger(entries: Entry[], requested = "0"): Balance {
  const sum = (types: LedgerType[]) => add(...entries.filter((e) => types.includes(e.entryType)).map((e) => e.amount));
  const allocation = sum(["allocation", "revision", "supplementary", "transfer_in", "transfer_out"]);
  return fromTotals({ allocation, commitment: sum(["commitment", "commitment_release"]), expenditure: sum(["expenditure"]), paid: sum(["payment"]) }, requested);
}

export function fromTotals(t: { allocation: string; commitment: string; expenditure: string; paid: string }, requested = "0"): Balance {
  const commitment = max(t.commitment, "0");
  const available = sub(sub(t.allocation, commitment), t.expenditure);
  return {
    allocation: m(t.allocation).toFixed(2), commitment, expenditure: m(t.expenditure).toFixed(2), paid: m(t.paid).toFixed(2),
    unpaid: max(sub(t.expenditure, t.paid), "0"), available, requested: m(requested).toFixed(2), uncommittedAfterRequests: sub(available, requested),
  };
}

/**
 * Ledger entries for recognising expenditure against a purchase: the commitment is released by up to
 * the remaining commitment of that purchase, and the full amount becomes expenditure. This is what
 * makes "paid amounts are never counted twice" hold.
 */
export function recognise(amount: string, remainingCommitment: string): Entry[] {
  const release = cmp(amount, remainingCommitment) <= 0 ? amount : max(remainingCommitment, "0");
  const out: Entry[] = [];
  if (!m(release).eq(0)) out.push({ entryType: "commitment_release", amount: m(release).times(-1).toFixed(2) });
  out.push({ entryType: "expenditure", amount: m(amount).toFixed(2) });
  return out;
}

export type Check = { ok: boolean; level: "ok" | "warn" | "block"; message: string | null; shortfall: string };
/** Can `amount` be committed against a line with this balance and control mode? */
export function checkAvailability(b: Pick<Balance, "available">, amount: string, controlMode: "warn" | "block", status: "open" | "frozen" | "closed" = "open"): Check {
  if (status !== "open") return { ok: false, level: "block", message: `This budget line is ${status}.`, shortfall: m(amount).toFixed(2) };
  const shortfall = max(sub(amount, b.available), "0");
  if (m(shortfall).eq(0)) return { ok: true, level: "ok", message: null, shortfall: "0.00" };
  return controlMode === "block"
    ? { ok: false, level: "block", message: "Not enough budget available on this line (hard limit).", shortfall }
    : { ok: true, level: "warn", message: "This exceeds the available budget and needs a budget-exception approval.", shortfall };
}
