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
