import Link from "next/link";

export const metadata = { title: "Help centre" };
const TOPICS = [
  { q: "How do I get started?", a: "Create your departments, add your employees (Employees → Add employee), then add this year's public holidays under Settings → Leave & holidays. Invite staff when you want them to use self-service." },
  { q: "How do I add my team?", a: "Settings → Members → Invite a member. Choose their roles, then copy the invitation link and send it to them. They sign up with the invited email address and join automatically." },
  { q: "How do employees use self-service?", a: "Invite the person under Settings → Members, then open their employee record and link their user account. They can then see their own record, request leave and see their balances. They never see anyone else's salary." },
  { q: "What do the roles mean?", a: "Owners can do everything. HR Managers keep employee records, leave and payroll. Payroll Officers prepare payroll. Managers see everyone and approve leave and payroll. Department Heads and every manager approve leave for their own direct reports. Employees use self-service. You can edit roles or create your own under Settings → Roles & permissions." },
  { q: "How are leave days counted?", a: "In working days, Sunday to Thursday. Fridays, Saturdays and the public holidays you add are not counted. A half day can be taken on a one-day request." },
  { q: "Where do the leave entitlements come from?", a: "The defaults follow the Maldives Employment Act: 30 days of annual leave after 12 months of service, 30 days of sick leave (a certificate is needed after 2 days), 10 days of family responsibility leave, 60 days of maternity leave and 3 days of paternity leave. Check them against the current Act and your contracts; you can change them under Settings → Leave & holidays." },
  { q: "Who can approve leave?", a: "The employee's direct manager (the person they report to), or anyone with the leave approval permission. Nobody can approve their own leave; the database refuses it even if someone tries to work around the screens." },
  { q: "How is pension calculated?", a: "Under the Maldives Retirement Pension Scheme, 7% from the employee and 7% from the employer on pensionable pay (basic salary plus any allowances marked pensionable). It is compulsory for Maldivian employees and optional for expatriates; untick 'Enrolled' on an employee to leave them out." },
  { q: "Who can see salaries?", a: "Only people with salary access (Owner, HR Manager and Payroll Officer by default) and the employee themself. Managers see their team's records without pay. Bank account numbers are encrypted and each time someone reveals one it is recorded in the audit log." },
  { q: "Can I export reports?", a: "Yes. Every report under Reports can be downloaded as Excel, CSV or PDF by people with the export permission. Each download is recorded in the audit log." },
  { q: "Who can see our data?", a: "Only members of your organisation, according to their roles. OceanX staff cannot see your records unless a time-limited, read-only support access is opened, which appears in your audit log." },
  { q: "I forgot my password", a: "Password reset by email is being set up. Until then, contact your organisation administrator or OceanX support." },
];

export default function Help() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12">
      <Link href="/start" className="link text-[13px]">← Back</Link>
      <h1 className="text-[24px] font-semibold tracking-tight mt-4">Help centre</h1>
      <p className="text-ink-2 mt-1">Getting started with OceanX HR.</p>
      <div className="mt-8 card divide-y divide-line">
        {TOPICS.map((t) => (
          <details key={t.q} className="p-5 group"><summary className="font-semibold cursor-pointer">{t.q}</summary><p className="text-ink-2 mt-2 text-[13.5px]">{t.a}</p></details>
        ))}
      </div>
    </main>
  );
}
