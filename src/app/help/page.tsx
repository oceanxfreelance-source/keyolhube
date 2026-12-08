import Link from "next/link";

export const metadata = { title: "Help centre" };
const TOPICS = [
  { q: "How do I add my team?", a: "Settings → Members → Invite a member. Choose their roles, then copy the invitation link and send it to them. They sign up with the invited email address and join automatically." },
  { q: "What do the roles mean?", a: "Roles bundle permissions. Owners can do everything. Employees create and track their own requests. Department heads, approvers, procurement, finance and receiving officers each get what their job needs. You can edit roles or create your own under Settings → Roles & permissions." },
  { q: "Council Edition and VIYA", a: "OceanX does not replace VIYA. Councils use OceanX for internal requests, budgets, approvals, quotations and tracking. Official purchase orders and payment vouchers are made in VIYA, and their reference numbers are recorded in OceanX for internal visibility." },
  { q: "Can people approve their own requests?", a: "Not by default. An owner can change this under Settings → Organisation, and the change is recorded in the audit log." },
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
