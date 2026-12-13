import Link from "next/link";

export const metadata = { title: "Help centre" };
const TOPICS = [
  { q: "How do I add my team?", a: "Settings → Members → Invite a member. Choose their roles, then copy the invitation link and send it to them. They sign up with the invited email address and join automatically." },
  { q: "What do the roles mean?", a: "Roles bundle permissions. Owners can do everything. Employees create and track their own requests. Department heads, approvers, procurement, finance and receiving officers each get what their job needs. You can edit roles or create your own under Settings → Roles & permissions." },
  { q: "Council Edition and VIYA", a: "OceanX does not replace VIYA. Councils use OceanX for internal requests, budgets, approvals, quotations and tracking. Official purchase orders and payment vouchers are made in VIYA, and their reference numbers are recorded in OceanX for internal visibility." },
  { q: "Can people approve their own requests?", a: "No. The person who raised a request is never asked to approve it, and nobody can approve a purchase order they created or an invoice they entered. The database enforces this too." },
  { q: "What do the budget figures mean?", a: "Allocation is the money given to a budget line. Committed is reserved by approved requests and purchase orders. Spent is approved invoices (or VIYA payments for councils). Paid is payments recorded. Available is allocation minus committed minus spent. Requested shows submitted requests that are not approved yet; it is not deducted." },
  { q: "Does the system choose the cheapest supplier?", a: "No. It highlights the lowest compliant quotation and other facts, but a person makes the selection and must record a reason. A fuller reason is required when the lowest compliant quotation is not chosen." },
  { q: "What is the three-way match?", a: "When an invoice is entered (Business Edition), it is compared with the purchase order prices and with the goods actually received. Any difference is flagged. A mismatched invoice can only be approved if the approver writes down why, and the approver cannot be the person who entered it." },
  { q: "Does recording a payment send money?", a: "No. Payments are made in your bank, by cheque or in VIYA. OceanX records them so balances, budgets and reports stay correct." },
  { q: "What is the difference between Asset Inventory and Stock?", a: "Asset Inventory is the fixed asset register: things you own and use for years, such as vehicles, computers and furniture. Each gets a tag number, a custodian and a book value that goes down over its useful life. Stock is for supplies that get used up, such as cleaning materials and stationery: you record deliveries in and issues out, and the system tells you when to reorder." },
  { q: "How is depreciation calculated?", a: "Straight line: the cost minus the expected residual value, spread evenly over the useful life, counted in whole months since the date acquired. Land and other assets you choose are not depreciated. The asset page shows the book value today and a year-by-year schedule." },
  { q: "Can stock go negative?", a: "No. You cannot issue more than is on hand, and the database itself refuses any movement that would take stock below zero. Corrections after a physical count are recorded as adjustments with a reason, so the history always adds up." },
  { q: "Can I export reports?", a: "Yes. Every report under Reports & Analytics can be downloaded as Excel, CSV or PDF by people with the export permission. Each download is recorded in the audit log." },
  { q: "Who can see our data?", a: "Only members of your organisation, according to their roles. OceanX staff cannot see your records unless a time-limited, read-only support access is opened, which appears in your audit log." },
  { q: "I forgot my password", a: "Password reset by email is being set up. Until then, contact your organisation administrator or OceanX support." },
];

export default function Help() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12">
      <Link href="/start" className="link text-[13px]">← Back</Link>
      <h1 className="text-[24px] font-semibold tracking-tight mt-4">Help centre</h1>
      <p className="text-ink-2 mt-1">Getting started with OceanX Procure.</p>
      <div className="mt-8 card divide-y divide-line">
        {TOPICS.map((t) => (
          <details key={t.q} className="p-5 group"><summary className="font-semibold cursor-pointer">{t.q}</summary><p className="text-ink-2 mt-2 text-[13.5px]">{t.a}</p></details>
        ))}
      </div>
    </main>
  );
}
