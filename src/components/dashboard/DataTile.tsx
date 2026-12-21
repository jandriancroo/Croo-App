import React from 'react';
import { ChevronLeft, ChevronRight, Pause } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One number on a tile face, already read and formatted by DataCube3D. */
export interface DataTileItem {
  key: string;
  label: string;
  value: string;
  raw: number | undefined;
  format: string;
  behind: boolean;
  tag?: React.ReactNode;
}

export interface DataTileFace {
  title: string;
  items: DataTileItem[];
}

interface DataTileProps {
  faces: DataTileFace[];
  bgClass: string;
  textClass: string;
  currentFace: number;
  frozen: boolean;
  onFace: (i: number) => void;
  onHover: (hovering: boolean) => void;
  onPointerDown: () => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

const COMPARISON = /^(SDLY|SDLW|SWLY|SMLY|LW|LM)\b/i;
const MIX_SHADES = ['#ffffff', 'rgba(255,255,255,.75)', 'rgba(255,255,255,.52)', 'rgba(255,255,255,.34)', 'rgba(255,255,255,.2)'];

/**
 * Flat dashboard tile (desktop, iPad and phone; never the iPhone Duo, which keeps
 * its cube). Same faces, same numbers and same timer as the 3D cube: one big
 * hero number (the face's first pick), up to four small numbers underneath.
 * Presentation only.
 */
export function DataTile({ faces, bgClass, textClass, currentFace, frozen, onFace, onHover, onPointerDown, onPointerUp, onPointerCancel }: DataTileProps) {
  const total = faces.length;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div
      className={cn('data-tile', bgClass, textClass)}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="data-tile__track" style={{ transform: `translateX(-${currentFace * 100}%)` }}>
        {faces.map((face, i) => <TileFace key={i} face={face} />)}
      </div>
      {total > 1 && (
        <div className="data-tile__nav" onPointerDown={stop} onPointerUp={stop}>
          <button type="button" aria-label="Previous face" className="data-tile__arrow" onClick={() => onFace((currentFace - 1 + total) % total)}>
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.8} />
          </button>
          <div className="data-tile__dots" aria-hidden>
            {faces.map((_, i) => <i key={i} className={i === currentFace ? 'on' : undefined} />)}
          </div>
          <button type="button" aria-label="Next face" className="data-tile__arrow" onClick={() => onFace((currentFace + 1) % total)}>
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.8} />
          </button>
        </div>
      )}
      {frozen && total > 1 && (
        <span className="data-tile__paused" aria-label="Paused"><Pause className="h-2.5 w-2.5" fill="currentColor" /></span>
      )}
    </div>
  );
}

function TileFace({ face }: { face: DataTileFace }) {
  const items = face.items;
  const title = <div className="data-tile__head"><div className="data-tile__title">{face.title}</div></div>;
  if (items.length === 0) return <div className="data-tile__page solo">{title}</div>;

  // Payment mix (4+ percentages): biggest share is the hero, one bar shows the split.
  const isMix = items.length >= 4 && items.every(x => x.format === 'percent');
  if (isMix) {
    const top = items.reduce((a, b) => ((b.raw ?? 0) > (a.raw ?? 0) ? b : a));
    const others = items.filter(x => x !== top).slice(0, 4);
    return (
      <div className="data-tile__page">
        {title}
        <div className="data-tile__hero"><b>{top.value}</b><span>{top.label.replace('%', '')} · top channel</span></div>
        <div className="data-tile__mix">
          {items.map((x, i) => <i key={x.key} style={{ flex: Math.max(0, x.raw ?? 0), background: MIX_SHADES[i % 5] }} />)}
        </div>
        <div className="data-tile__stats data-tile__stats--legend">
          {others.map(x => (
            <div key={x.key} className="data-tile__stat">
              <b>{x.value}</b>
              <span><em style={{ background: MIX_SHADES[items.indexOf(x) % 5] }} />{x.label.replace('%', '')}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const [hero, ...rest0] = items;
  const rest = rest0.slice(0, 4);
  const goal = items.find(x => /goal/i.test(x.label)) ?? items.find(x => /pace/i.test(x.label));
  const pace = items.find(x => /pace/i.test(x.label));
  const comp = items.find(x => COMPARISON.test(x.label));
  let bar: React.ReactNode = null;
  if (goal && goal !== hero && hero.format === 'currency' && hero.raw != null && goal.raw) {
    const max = Math.max(goal.raw, hero.raw);
    const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    bar = (
      <div className="data-tile__bar">
        <i style={{ width: pct(hero.raw) }} />
        {pace && pace !== goal && pace.raw != null && <u style={{ left: pct(pace.raw) }} />}
      </div>
    );
  }
  let chip: React.ReactNode = null;
  if (pace && comp && pace.raw != null && comp.raw) {
    const d = ((pace.raw - comp.raw) / comp.raw) * 100;
    chip = <div className={cn('data-tile__chip', d < 0 && 'neg')}>{d < 0 ? '▼' : '▲'} {Math.abs(d).toFixed(1)}% pace vs {comp.label}</div>;
  }
  const layout = rest.length === 0 ? 'solo' : rest.length <= 2 && !bar ? 'sparse' : '';
  return (
    <div className={cn('data-tile__page', layout)}>
      {title}
      <div className="data-tile__hero"><b>{hero.value}</b><span>{hero.label}{hero.tag}</span></div>
      {bar}
      {chip}
      {rest.length > 0 && (
        <div className="data-tile__stats">
          {rest.map(x => (
            <div key={x.key} className="data-tile__stat">
              <b>{x.value}{x.behind && <small aria-label="Behind">▼</small>}</b>
              <span>{x.label}{x.tag}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
