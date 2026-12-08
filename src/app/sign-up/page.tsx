import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/ui/auth/AuthForm";
import { AuthShell } from "@/ui/auth/AuthShell";

export const metadata = { title: "Create account" };
export default async function SignUp({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams;
  return (
    <AuthShell title="Create your account" subtitle="Then create your organisation or accept an invitation." footer={<>Already have an account? <Link className="link" href="/sign-in">Sign in</Link></>}>
      <Suspense><AuthForm mode="sign-up" defaultEmail={email} /></Suspense>
    </AuthShell>
  );
}
