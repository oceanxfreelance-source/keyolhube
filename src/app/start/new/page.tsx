import Link from "next/link";
import { userPage } from "@/lib/page";
import { createOrgAction } from "../actions";
import { NewOrgForm } from "./NewOrgForm";

export const metadata = { title: "Create organisation" };
export default async function NewOrg() {
  await userPage("/start/new");
  return (
    <main className="max-w-xl mx-auto px-6 py-12">
      <Link href="/start" className="link text-[13px]">← Back</Link>
      <h1 className="text-[22px] font-semibold tracking-tight mt-4">Create your organisation</h1>
      <p className="text-ink-2 mt-1 mb-8">Takes a minute. Roles, settings and a trial plan are set up automatically.</p>
      <NewOrgForm action={createOrgAction} />
    </main>
  );
}
