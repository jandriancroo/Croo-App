import { useEffect, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";

/**
 * Small-print status for screens that show saved numbers first and refresh in
 * the background: "Refreshing…" with a spinner, then "Updated just now",
 * then "Updated 5 min ago" as time passes.
 */
export function RefreshStatus({
  refreshing,
  updatedAt,
  className = "",
}: {
  refreshing: boolean;
  updatedAt: number | undefined;
  className?: string;
}) {
  const [justFinished, setJustFinished] = useState(false);
  const [wasRefreshing, setWasRefreshing] = useState(refreshing);
  const [, tick] = useState(0);

  useEffect(() => {
    if (wasRefreshing && !refreshing) {
      setJustFinished(true);
      const t = window.setTimeout(() => setJustFinished(false), 4000);
      setWasRefreshing(false);
      return () => window.clearTimeout(t);
    }
    if (refreshing) setWasRefreshing(true);
  }, [refreshing, wasRefreshing]);

  // Keep "5 min ago" honest while the page stays open.
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  if (!refreshing && !updatedAt) return null;

  let text: string;
  if (refreshing) text = "Refreshing…";
  else if (justFinished || (updatedAt && Date.now() - updatedAt < 60_000)) text = "Updated just now";
  else text = `Updated ${formatDistanceToNowStrict(updatedAt!, { addSuffix: true })}`;

  return (
    <div
      className={`flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground ${className}`}
      aria-live="polite"
    >
      {refreshing ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : justFinished ? (
        <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
      ) : null}
      <span>{text}</span>
    </div>
  );
}

export default RefreshStatus;
