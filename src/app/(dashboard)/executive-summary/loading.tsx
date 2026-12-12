/** Loading state of the dashboard (server rendering of a new project / data date / filter). */
export default function Loading() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading dashboard">
      <div className="h-8 w-80 animate-pulse rounded bg-muted" />
      <div className="h-16 animate-pulse rounded-xl bg-muted" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 11 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-xl bg-muted" />
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="h-80 animate-pulse rounded-xl bg-muted" />
        <div className="h-80 animate-pulse rounded-xl bg-muted" />
      </div>
      <span className="sr-only">Loading dashboard…</span>
    </div>
  );
}
