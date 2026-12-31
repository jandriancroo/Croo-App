/** Chat bubble with the unread hiring-message count inside, for menu rows. */
export function HiringBubble({ count, className = '' }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={`relative inline-flex size-7 shrink-0 items-center justify-center ${className}`} aria-label={`${count} unread hiring messages`}>
      <svg viewBox="0 0 24 24" className="absolute inset-0 size-full fill-accent" aria-hidden="true">
        <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      </svg>
      <span className="relative text-[11px] font-bold leading-none text-accent-foreground">{count > 9 ? '9+' : count}</span>
    </span>
  );
}

/** "3 new" pill for the Hiring menu rows: applications from the last 48 hours. */
export function ApplicantBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-destructive px-2 text-[11px] font-bold leading-none text-destructive-foreground" aria-label={`${count} new applications`}>
      {count > 99 ? '99+' : count} new
    </span>
  );
}
