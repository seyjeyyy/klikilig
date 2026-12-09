import { SiteHeader } from "./SiteHeader";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader minimal />
      <main id="main" className="mx-auto w-full max-w-md px-4 pb-16 pt-4 sm:pt-10">
        <div className="card p-6 sm:p-8">
          <h1 className="text-3xl text-burgundy sm:text-4xl">{title}</h1>
          {subtitle && <div className="mt-2 text-ink-soft">{subtitle}</div>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "success" | "error"; children: React.ReactNode }) {
  const cls = tone === "success" ? "border-emerald-700/30 bg-emerald-50 text-emerald-900"
    : tone === "error" ? "border-cherry/40 bg-blush text-cherry-dark" : "border-rose bg-ivory text-burgundy";
  return <div role={tone === "error" ? "alert" : "status"} className={`mb-4 rounded-2xl border px-4 py-3 text-sm font-medium ${cls}`}>{children}</div>;
}

export function NotConfigured() {
  return <Notice tone="error">Klikilig isn’t connected to its database yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see README).</Notice>;
}
