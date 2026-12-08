import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/ui/auth/AuthForm";
import { AuthShell } from "@/ui/auth/AuthShell";

export const metadata = { title: "Sign in" };
export default function SignIn() {
  return (
    <AuthShell title="Sign in" subtitle="Welcome back to OceanX Procure." footer={<>New to OceanX Procure? <Link className="link" href="/sign-up">Create an account</Link><p className="mt-3 text-ink-3 text-[12px]">Forgot your password? Password reset by email is being set up; until then your organisation administrator or OceanX support can help.</p></>}>
      <Suspense><AuthForm mode="sign-in" /></Suspense>
    </AuthShell>
  );
}
