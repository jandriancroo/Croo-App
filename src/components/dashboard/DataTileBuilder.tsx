import { Plus, X, ChevronLeft, ChevronRight, Paintbrush } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { METRIC_CONFIGS, METRIC_GROUPS, type MetricType } from './DashboardWidget';
import { THEME_COLORS, getThemeColorClass, getThemeTextClass, isThemeColorKey, type ThemeColorKey } from '@/utils/themeColors';
import { useState } from 'react';

const MAX_PER_FACE = 5; // 1 hero + 4 small numbers (same 5 the cube always allowed)

interface Props {
  faceMetrics: MetricType[][];
  setFaceMetrics: (v: MetricType[][]) => void;
  faceTitles: string[];
  setFaceTitles: (v: string[]) => void;
  numFaces: number;
  setNumFaces: (n: number) => void;
  activeFace: number;
  setActiveFace: (n: number) => void;
  accentColor?: string;
  onAccentColor: (key: ThemeColorKey) => void;
  /** Optional gate for a pick (e.g. kiosk confirmation). Call apply() to go ahead. */
  confirmMetric?: (m: MetricType, apply: () => void) => void;
}

/**
 * Edit a data cube on the tile itself. Same saved shape as before
 * (faceMetrics / faceTitles / numFaces / accent color): the hero is simply the first
 * metric in a face's list, so nothing changes in the database.
 */
export function DataTileBuilder({
  faceMetrics, setFaceMetrics, faceTitles, setFaceTitles, numFaces, setNumFaces,
  activeFace, setActiveFace, accentColor, onAccentColor, confirmMetric,
}: Props) {
  const face = Math.min(activeFace, numFaces - 1);
  const metrics = faceMetrics[face] ?? [];
  const colorKey: ThemeColorKey = isThemeColorKey(accentColor ?? '') ? (accentColor as ThemeColorKey) : 'primary';
  const [paintOpen, setPaintOpen] = useState(false);
  // Which number is being edited: index into metrics, or 'new' for the next empty slot.
  const [slot, setSlot] = useState<number | 'new' | null>(null);
  const [category, setCategory] = useState<string>(METRIC_GROUPS[0]?.label ?? '');

  const setFace = (next: MetricType[]) => {
    const u = faceMetrics.map(m => [...m]);
    u[face] = next;
    setFaceMetrics(u);
  };
  const usedHere = new Set(metrics);
  const group = METRIC_GROUPS.find(g => g.label === category) ?? METRIC_GROUPS[0];

  const pick = (m: MetricType) => {
    const at = slot;
    const apply = () => {
      if (at === 'new') setFace([...metrics, m]);
      else if (at !== null) setFace(metrics.map((x, i) => (i === at ? m : x)));
      setSlot(null);
    };
    if (confirmMetric) confirmMetric(m, apply); else apply();
  };
  const openSlot = (s: number | 'new') => {
    setSlot(s);
    const cur = s === 'new' ? undefined : metrics[s];
    const g = cur ? METRIC_GROUPS.find(gr => gr.metrics.includes(cur)) : undefined;
    if (g) setCategory(g.label);
  };
  const remove = (i: number) => {
    setFace(metrics.filter((_, idx) => idx !== i));
    setSlot(null);
  };
  const addFace = () => {
    if (numFaces >= 4) return;
    setNumFaces(numFaces + 1);
    setActiveFace(numFaces);
    setSlot(null);
  };
  const removeFace = () => {
    if (numFaces <= 1) return;
    // Shift later faces up; the last slot is cleared.
    const m = faceMetrics.map(x => [...x]);
    const t = [...faceTitles];
    m.splice(face, 1); m.push([]);
    t.splice(face, 1); t.push('');
    setFaceMetrics(m);
    setFaceTitles(t);
    setNumFaces(numFaces - 1);
    setActiveFace(Math.max(0, face - 1));
    setSlot(null);
  };
  const go = (d: number) => { setActiveFace((face + d + numFaces) % numFaces); setSlot(null); };

  const [hero, ...rest] = metrics;
  const label = (m: MetricType) => METRIC_CONFIGS[m]?.shortLabel ?? m;
  const chip = 'rounded-lg bg-white/15 px-2.5 py-1.5 text-left transition hover:bg-white/25 relative';
  const selected = (i: number) => slot === i && 'ring-2 ring-white';

  return (
    <div className="space-y-3">
      {/* The tile itself is the editor */}
      <div className={cn('relative rounded-3xl p-4 pb-3 shadow-md', getThemeColorClass(colorKey), getThemeTextClass(colorKey))}>
        <div className="flex items-center gap-2">
          <Input
            value={faceTitles[face] ?? ''}
            onChange={(e) => { const t = [...faceTitles]; t[face] = e.target.value; setFaceTitles(t); }}
            placeholder={['Daily', 'Weekly', 'Monthly', 'Overview'][face] ?? 'Face title'}
            className="h-7 flex-1 border-0 bg-white/15 px-2 text-xs font-extrabold uppercase tracking-wider text-inherit placeholder:text-inherit placeholder:opacity-60 focus-visible:ring-white/60"
            aria-label="Face title"
          />
          <button type="button" aria-label="Change color" onClick={() => setPaintOpen(o => !o)}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 hover:bg-white/30">
            <Paintbrush className="h-3.5 w-3.5" />
          </button>
        </div>
        {paintOpen && (
          <div className="mt-2 flex gap-2">
            {THEME_COLORS.map(c => (
              <button key={c.key} type="button" title={c.label} aria-label={c.label}
                onClick={() => { onAccentColor(c.key); setPaintOpen(false); }}
                className={cn('h-6 w-6 rounded-full border-2 border-white/80', getThemeColorClass(c.key), c.key === colorKey && 'ring-2 ring-white ring-offset-1 ring-offset-transparent')} />
            ))}
          </div>
        )}

        {/* Hero */}
        <div className="mt-3">
          {hero ? (
            <div className="relative inline-block">
              <button type="button" onClick={() => openSlot(0)} className={cn('rounded-xl px-2 py-1 text-left hover:bg-white/15', selected(0))}>
                <div className="text-3xl font-extrabold leading-none">$0,000</div>
                <div className="mt-1 text-xs font-semibold opacity-80">{label(hero)} · hero</div>
              </button>
              <button type="button" aria-label="Remove hero" onClick={() => remove(0)}
                className="absolute -right-3 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-black/40"><X className="h-3 w-3" /></button>
            </div>
          ) : (
            <button type="button" onClick={() => openSlot('new')}
              className={cn('flex h-16 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/50 text-sm font-bold hover:bg-white/10', slot === 'new' && 'ring-2 ring-white')}>
              <Plus className="h-4 w-4" /> Add hero
            </button>
          )}
        </div>

        {/* Small numbers */}
        {hero && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {rest.map((m, i) => (
              <div key={m} className="relative">
                <button type="button" onClick={() => openSlot(i + 1)} className={cn(chip, 'w-full', selected(i + 1))}>
                  <div className="text-base font-extrabold leading-tight">0,000</div>
                  <div className="truncate text-[11px] font-semibold opacity-80">{label(m)}</div>
                </button>
                <button type="button" aria-label={`Remove ${label(m)}`} onClick={() => remove(i + 1)}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/40"><X className="h-3 w-3" /></button>
              </div>
            ))}
            {metrics.length < MAX_PER_FACE && (
              <button type="button" onClick={() => openSlot('new')}
                className={cn('flex items-center justify-center gap-1 rounded-lg border-2 border-dashed border-white/50 px-2.5 py-2 text-xs font-bold hover:bg-white/10', slot === 'new' && 'ring-2 ring-white')}>
                <Plus className="h-3.5 w-3.5" /> Add data
              </button>
            )}
          </div>
        )}

        {/* Faces: arrows + dots */}
        <div className="mt-3 flex items-center justify-center gap-2">
          {numFaces > 1 && (
            <button type="button" aria-label="Previous face" onClick={() => go(-1)} className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 hover:bg-white/30">
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="flex gap-1.5">
            {Array.from({ length: numFaces }).map((_, i) => (
              <button key={i} type="button" aria-label={`Face ${i + 1}`} onClick={() => { setActiveFace(i); setSlot(null); }}
                className={cn('h-1.5 rounded-full bg-white transition-all', i === face ? 'w-5' : 'w-1.5 opacity-40')} />
            ))}
          </div>
          {numFaces > 1 && (
            <button type="button" aria-label="Next face" onClick={() => go(1)} className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20 hover:bg-white/30">
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* One editing row */}
      {slot !== null && group && (
        <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-2.5">
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground">Category</p>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {METRIC_GROUPS.map(g => <SelectItem key={g.label} value={g.label}>{g.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground">Data point</p>
            <Select value="" onValueChange={(v) => pick(v as MetricType)}>
              <SelectTrigger className="h-9"><SelectValue placeholder="Choose…" /></SelectTrigger>
              <SelectContent>
                {group.metrics.map(m => (
                  <SelectItem key={m} value={m} disabled={usedHere.has(m) && metrics[slot === 'new' ? -1 : slot] !== m}>
                    {METRIC_CONFIGS[m]?.label ?? m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          {numFaces === 1 ? 'One face (no rotation)' : `Face ${face + 1} of ${numFaces}`} · {metrics.length}/{MAX_PER_FACE} numbers
        </span>
        <div className="flex items-center gap-2">
          {numFaces > 1 && (
            <button type="button" onClick={removeFace} className="text-destructive underline-offset-2 hover:underline">Remove this face</button>
          )}
          {numFaces < 4 && (
            <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={addFace}>
              <Plus className="h-3 w-3" /> Face
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
