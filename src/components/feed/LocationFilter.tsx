import { useState } from 'react';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import type { ChatStore } from '@/lib/chatScope';

/** "All locations" pill that drops the store list down in place (pushes the page, no sheet or popover). */
export function LocationFilter({ stores, value, onChange }: { stores: ChatStore[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  if (stores.length < 2) return null;
  const options = [{ id: 'all', name: 'All locations' }, ...stores];
  const label = options.find((o) => o.id === value)?.name ?? 'All locations';

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-semibold shadow-sm"
      >
        <MapPin className="h-4 w-4 text-primary" />
        {label}
        <ChevronDown className={`h-4 w-4 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="mt-2 max-h-72 overflow-y-auto rounded-[22px] border border-border bg-card p-1.5 shadow-sm">
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                aria-pressed={o.id === value}
                onClick={() => { onChange(o.id); setOpen(false); }}
                className="flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-sm font-medium hover:bg-muted"
              >
                <span className="truncate">{o.name}</span>
                {o.id === value && <Check className="h-4 w-4 shrink-0 text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
