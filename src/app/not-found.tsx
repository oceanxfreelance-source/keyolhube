import Link from "next/link";
export default function NotFound() {
  return (
    <main className="min-h-dvh grid place-items-center px-6">
      <div className="text-center"><div className="text-[13px] font-semibold text-accent">404</div><h1 className="text-[22px] font-semibold mt-1">Page not found</h1>
        <p className="text-ink-2 mt-1">It may not exist, or you may not have access to it.</p><Link className="btn btn-primary mt-6" href="/start">Go to your organisations</Link></div>
    </main>
  );
}
