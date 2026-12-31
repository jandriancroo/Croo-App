import { MapPin } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const CHIP = 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold uppercase min-w-0';

/** Store chip on a post. With more than one store, a tap lists them. */
export function StoreTag({ label, names }: { label: string; names: string[] }) {
  const body = (
    <>
      <MapPin aria-hidden className="h-3 w-3 shrink-0" />
      <span className="truncate">{label}</span>
    </>
  );
  if (names.length < 2) return <span className={CHIP}>{body}</span>;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={CHIP} aria-label={`${label}: show which stores`}>{body}</button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-[16rem] rounded-2xl p-2">
        <ul className="max-h-60 overflow-y-auto">
          {names.map((n) => <li key={n} className="px-2 py-1 text-sm">{n}</li>)}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
