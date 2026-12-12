import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold text-primary">Page not found</h1>
      <p className="text-sm text-muted-foreground">The requested page does not exist in the Project Controls Dashboard.</p>
      <Link href="/executive-summary" className="text-sm font-medium text-primary underline underline-offset-4">
        Go to Executive Summary
      </Link>
    </div>
  );
}
