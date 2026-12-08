import Link from "next/link";
import { getSessionUser } from "@/modules/access/context";
import { previewInvitation } from "@/modules/members/service";
import { AuthShell } from "@/ui/auth/AuthShell";
import { Notice } from "@/ui/core";
import { acceptInviteAction } from "../../start/actions";
import { AcceptButton } from "./AcceptButton";

export const metadata = { title: "Invitation" };

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = /^[\w-]{20,100}$/.test(token) ? await previewInvitation(token) : null;
  const user = await getSessionUser();
  if (!inv || inv.used || inv.expired) {
    return <AuthShell title="Invitation not valid" subtitle="This invitation has expired, was already used or was cancelled."><Notice tone="amber">Ask your organisation administrator to send a new invitation.</Notice></AuthShell>;
  }
  const next = `/invite/${token}`;
  return (
    <AuthShell title={`Join ${inv.org_name}`} subtitle={`You have been invited to OceanX Procure as ${inv.email}.`}>
      {!user ? (
        <div className="space-y-3">
          <Link className="btn btn-primary w-full h-10" href={`/sign-up?email=${encodeURIComponent(inv.email)}&next=${encodeURIComponent(next)}`}>Create an account</Link>
          <Link className="btn w-full h-10" href={`/sign-in?next=${encodeURIComponent(next)}`}>I already have an account</Link>
        </div>
      ) : user.email.toLowerCase() !== inv.email.toLowerCase() ? (
        <Notice tone="amber" title="Different account">You are signed in as {user.email}, but this invitation is for {inv.email}. Sign out and sign in with the invited address.</Notice>
      ) : (
        <AcceptButton action={acceptInviteAction.bind(null, token)} />
      )}
    </AuthShell>
  );
}
