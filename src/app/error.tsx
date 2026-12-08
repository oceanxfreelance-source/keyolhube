"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="min-h-[60vh] grid place-items-center px-6">
      <div className="text-center"><h1 className="text-[20px] font-semibold">Something went wrong</h1>
        <p className="text-ink-2 mt-1">The problem has been logged. Please try again.</p><button className="btn btn-primary mt-6" onClick={reset}>Try again</button></div>
    </main>
  );
}
