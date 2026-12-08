import Link from "next/link";
import { redirect } from "next/navigation";
import { ForbiddenError, UnauthenticatedError } from "@/lib/errors";
import { requirePlatform } from "@/modules/platform/service";
import { ThemeToggle, UserMenu } from "@/ui/shell/HeaderControls";

export const metadata = { title: { default: "Platform", template: "%s · OceanX Platform" } };

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  let who: Awaited<ReturnType<typeof requirePlatform>>;
  try { who = await requirePlatform(); } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/sign-in?next=/platform");
    if (e instanceof ForbiddenError) redirect("/start?notice=" + encodeURIComponent("The platform area is for OceanX staff only."));
    throw e;
  }
  return (
    <div className="min-h-dvh">
      <header className="h-14 bg-nav text-nav-ink flex items-center gap-6 px-6">
        <Link href="/platform" className="flex items-center gap-2.5"><span className="size-7 rounded-md bg-accent grid place-items-center text-white font-bold text-[13px]">OX</span><span className="text-white font-semibold">OceanX Platform</span></Link>
        <nav className="flex gap-1 text-[13px]">
          <Link className="px-3 py-1.5 rounded hover:bg-white/5 hover:text-white" href="/platform">Organisations</Link>
          <Link className="px-3 py-1.5 rounded hover:bg-white/5 hover:text-white" href="/platform/plans">Plans</Link>
          <Link className="px-3 py-1.5 rounded hover:bg-white/5 hover:text-white" href="/platform/audit">Platform audit</Link>
        </nav>
        <div className="ml-auto flex items-center gap-2 [&_.btn]:text-nav-ink"><span className="text-[11.5px] uppercase tracking-wide">{who.role}</span><ThemeToggle /><UserMenu name={who.user.name} email={who.user.email} roles={`Platform ${who.role}`} platform /></div>
      </header>
      <main className="max-w-[1360px] mx-auto px-6 py-7">{children}</main>
    </div>
  );
}
