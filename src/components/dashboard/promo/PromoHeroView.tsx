import type * as React from 'react';
import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pause, Trophy } from 'lucide-react';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { cn } from '@/lib/utils';
import { ALL_ITEMS_REF, type PromoSlide, type PromoBorder } from '@/lib/promoTrackers';
import { PromoBorderOverlay } from './PromoBorderOverlay';

export type PromoPeriodKey = 'day' | 'yday' | 'wtd' | 'promo';
export const PROMO_PERIOD_OPTIONS: { value: PromoPeriodKey; label: string }[] = [
  { value: 'day', label: 'Today' },
  { value: 'yday', label: 'Yesterday' },
  { value: 'wtd', label: 'Week' },
  { value: 'promo', label: 'Campaign' },
];

/** Fixed hero height at every viewport. */
export const PROMO_HERO_HEIGHT_CLASS = 'h-[220px]';

interface PromoHeroViewProps {
  title: string;
  slides: PromoSlide[];
  activeRef: string;
  subtitle: string;
  dayLabel: string | null;
  rankLabel: string;
  canExpand: boolean;
  expanded: boolean;
  paused: boolean;
  reducedMotion: boolean;
  period: PromoPeriodKey;
  campaignImageUrl: string | null;
  onPeriodChange: (p: PromoPeriodKey) => void;
  onSelectSlide?: (ref: string) => void;
  onRankTap?: () => void;
  onLongPress?: () => void;
  onSwipe?: (dir: 'next' | 'prev') => void;
  interactive?: boolean;
  border?: PromoBorder | null;
  borderWinner?: boolean;
  borderClosing?: boolean;
  borderPaused?: boolean;
  /** 'modern' (default outside the iPhone Duo): name and live status live in the
   *  section title, an item slider replaces the photo dots, the rank sits top-right
   *  and the periods sit in a strip under the photo. 'classic' is the Duo look. */
  variant?: 'classic' | 'modern';
}

const INK = 'text-[hsl(var(--promo-ink))]';

export function PromoHeroView({
  title, slides, activeRef, subtitle, dayLabel, rankLabel, canExpand, expanded, paused,
  reducedMotion, period, campaignImageUrl, onPeriodChange, onSelectSlide, onRankTap,
  onLongPress, onSwipe, interactive = true, border, borderWinner = false, borderClosing = false, borderPaused,
  variant = 'classic',
}: PromoHeroViewProps) {
  const activeSlide = slides.find(s => s.ref === activeRef) ?? slides[0];
  const activeImage = activeSlide?.imageUrl ?? campaignImageUrl;
  const images = Array.from(new Set(slides.map(s => s.imageUrl).concat(campaignImageUrl).filter(Boolean))) as string[];
  const fade = reducedMotion ? 'duration-0' : 'duration-700';

  // Long-press + swipe on the photo layer only (controls sit above it).
  const pressTimer = useRef<number | null>(null);
  const startX = useRef<number | null>(null);
  const longPressed = useRef(false);
  const clearPress = () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); pressTimer.current = null; };
  useEffect(() => clearPress, []);

  const dotsRef = useRef<HTMLDivElement>(null);
  const dotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => {
    const box = dotsRef.current; const el = dotRefs.current[activeRef];
    if (!box || !el) return;
    const left = el.offsetLeft; const right = left + el.offsetWidth;
    if (left < box.scrollLeft) box.scrollTo({ left, behavior: reducedMotion ? 'auto' : 'smooth' });
    else if (right > box.scrollLeft + box.clientWidth) box.scrollTo({ left: right - box.clientWidth + 16, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [activeRef, reducedMotion]);

  const manyDots = slides.length > 5;
  const decorated = !!border || borderWinner || borderClosing;

  if (variant === 'modern') {
    return (
      <PromoHeroModern
        slides={slides} images={images} activeImage={activeImage} fade={fade} subtitle={subtitle}
        rankLabel={rankLabel} canExpand={canExpand} expanded={expanded} paused={paused} reducedMotion={reducedMotion}
        period={period} onPeriodChange={onPeriodChange} onRankTap={onRankTap} onSwipe={onSwipe} interactive={interactive}
        border={border} borderWinner={borderWinner} borderClosing={borderClosing} borderPaused={borderPaused}
        decorated={decorated} activeRef={activeRef}
        gesture={interactive ? {
          onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
          onPointerDown: () => {
            longPressed.current = false;
            clearPress();
            pressTimer.current = window.setTimeout(() => { longPressed.current = true; onLongPress?.(); }, 500);
          },
          onPointerUp: clearPress,
          onPointerLeave: clearPress,
          onPointerCancel: clearPress,
          onTouchStart: (e: React.TouchEvent) => { startX.current = e.touches[0].clientX; },
          onTouchMove: (e: React.TouchEvent) => { if (startX.current !== null && Math.abs(e.touches[0].clientX - startX.current) > 10) clearPress(); },
          onTouchEnd: (e: React.TouchEvent) => {
            if (startX.current === null) return;
            const dx = e.changedTouches[0].clientX - startX.current;
            startX.current = null;
            if (!longPressed.current && Math.abs(dx) > 40) onSwipe?.(dx < 0 ? 'next' : 'prev');
          },
        } : null}
      />
    );
  }

  return (
    <div data-promo-border-space data-decorated={decorated || undefined} className="min-w-0 w-full overflow-visible">
    <div data-promo-hero className={cn('relative w-full overflow-visible rounded-3xl shadow-md', !activeImage && 'bg-primary', PROMO_HERO_HEIGHT_CLASS)}>
      {/* Photo layers (crossfade) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {images.map(url => (
        <img key={url} src={url} alt="" aria-hidden loading="lazy" draggable={false}
          className={cn('absolute inset-0 h-full w-full select-none object-cover transition-opacity', fade, url === activeImage ? 'opacity-100' : 'opacity-0')} />
      ))}
      {/* Shade: dark from the top, light at the very bottom */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,hsl(var(--promo-shade)/0.6)_0%,hsl(var(--promo-shade)/0)_50%,hsl(var(--promo-shade)/0)_70%,hsl(var(--promo-shade)/0.25)_100%)]" />
      </div>
      {/* Black picture frame: decorative borders hang off this outer edge */}
      <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] border-[6px] border-[hsl(var(--promo-frame))]" />
      <PromoBorderOverlay border={border} winner={borderWinner} closing={borderClosing} paused={borderPaused ?? paused} reducedMotion={reducedMotion} />

      {/* Photo gesture layer */}
      {interactive && (
        <div
          className="absolute inset-0 touch-pan-y select-none [-webkit-touch-callout:none]"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={() => {
            longPressed.current = false;
            clearPress();
            pressTimer.current = window.setTimeout(() => { longPressed.current = true; onLongPress?.(); }, 500);
          }}
          onPointerUp={clearPress}
          onPointerLeave={clearPress}
          onPointerCancel={clearPress}
          onTouchStart={(e) => { startX.current = e.touches[0].clientX; }}
          onTouchMove={(e) => { if (startX.current !== null && Math.abs(e.touches[0].clientX - startX.current) > 10) clearPress(); }}
          onTouchEnd={(e) => {
            if (startX.current === null) return;
            const dx = e.changedTouches[0].clientX - startX.current;
            startX.current = null;
            if (!longPressed.current && Math.abs(dx) > 40) onSwipe?.(dx < 0 ? 'next' : 'prev');
          }}
        />
      )}

      {/* Top: title (left) + LIVE chip (right). The item line sits below and
          spans the full card width, so it never borrows the chip's column. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col">
        <div className="flex items-start gap-2">
          <div key={activeRef} className={cn('min-w-0 flex-1', !reducedMotion && 'animate-in fade-in duration-500')}>
            <p className={cn('line-clamp-2 break-words text-[25px] font-black uppercase leading-[0.92] tracking-[-0.02em] [text-shadow:0_1px_6px_hsl(var(--promo-shade)/0.35)]', INK)}>
              {title}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[hsl(var(--success-soft))] px-2.5 text-[11px] font-bold uppercase tracking-wide text-[hsl(var(--success))] shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--success))]" />
              LIVE{dayLabel ? ` · ${dayLabel}` : ''}
            </span>
            {paused && (
              <span aria-label="Autoplay paused" className="flex h-6 w-6 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm">
                <Pause className="h-3 w-3" />
              </span>
            )}
          </div>
        </div>
        {subtitle && (
          <p
            key={`sub-${activeRef}`}
            className={cn('mt-1.5 line-clamp-2 text-[13px] font-semibold [text-shadow:0_1px_4px_hsl(var(--promo-shade)/0.4)]', INK, !reducedMotion && 'animate-in fade-in duration-500')}
          >{subtitle}</p>
        )}
      </div>

      {/* Bottom: dots + rank chip, then period selector */}
      <div className="absolute inset-x-3 bottom-3 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div
            ref={dotsRef}
            className={cn('no-scrollbar -my-1.5 flex min-w-0 flex-1 items-center overflow-x-auto',
              manyDots && '[mask-image:linear-gradient(to_right,black_80%,transparent)]')}
          >
            {slides.length > 1 && slides.map(s => {
              const active = s.ref === activeRef;
              const isAll = s.ref === ALL_ITEMS_REF;
              const img = s.imageUrl;
              return (
                <button
                  key={s.ref}
                  ref={(el) => { dotRefs.current[s.ref] = el; }}
                  type="button"
                  disabled={!interactive}
                  aria-label={isAll ? 'All items' : s.label}
                  aria-pressed={active}
                  onClick={() => onSelectSlide?.(s.ref)}
                  className="flex h-11 w-10 shrink-0 items-center justify-center"
                >
                  <span
                    className={cn(
                      'relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-primary bg-cover bg-center ring-2 ring-[hsl(var(--promo-ink))]',
                      active && 'outline outline-2 outline-offset-2 outline-accent',
                    )}
                    style={img ? { backgroundImage: `url("${img}")` } : undefined}
                  >
                    {isAll && (
                      <>
                        <span className="absolute inset-0 bg-[hsl(var(--promo-shade)/0.45)]" />
                        <span className={cn('relative text-[10px] font-black', INK)}>ALL</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {canExpand ? (
            <button
              type="button"
              disabled={!interactive}
              onClick={onRankTap}
              aria-expanded={expanded}
              aria-label={`Rank ${rankLabel}. ${expanded ? 'Hide' : 'Show'} ranking`}
              className="relative flex h-8 shrink-0 items-center rounded-full bg-card shadow-sm after:absolute after:-inset-y-1.5 after:inset-x-0"
            >
              <span className="flex h-full items-center gap-1.5 rounded-full bg-primary/15 pl-3 pr-2 text-[13px] font-bold tabular-nums text-primary">
                <Trophy className="h-3.5 w-3.5" />
                {rankLabel}
                <span className="h-3.5 w-px bg-primary/30" />
                {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </span>
            </button>
          ) : (
            <span className="flex h-8 shrink-0 items-center rounded-full bg-card shadow-sm">
              <span className="flex h-full items-center gap-1.5 rounded-full bg-primary/15 px-3 text-[13px] font-bold tabular-nums text-primary">
                <Trophy className="h-3.5 w-3.5" />
                {rankLabel}
              </span>
            </span>
          )}
        </div>
        <SegmentedControl
          value={period}
          onValueChange={onPeriodChange}
          options={PROMO_PERIOD_OPTIONS}
          variant="primary"
          fullWidth
          aria-label="Period"
          className="h-8 bg-card shadow-sm"
          itemClassName="relative px-1 text-[13px] md:text-[13px] after:absolute after:-inset-y-1.5 after:inset-x-0"
        />
      </div>
    </div>
    </div>
  );
}

/** Height of the period strip under the photo in the modern look. */
const STRIP_H = 44;

interface PromoHeroModernProps {
  slides: PromoSlide[];
  images: string[];
  activeImage: string | null | undefined;
  activeRef: string;
  fade: string;
  subtitle: string;
  rankLabel: string;
  canExpand: boolean;
  expanded: boolean;
  paused: boolean;
  reducedMotion: boolean;
  period: PromoPeriodKey;
  onPeriodChange: (p: PromoPeriodKey) => void;
  onRankTap?: () => void;
  onSwipe?: (dir: 'next' | 'prev') => void;
  interactive: boolean;
  border?: PromoBorder | null;
  borderWinner: boolean;
  borderClosing: boolean;
  borderPaused?: boolean;
  decorated: boolean;
  gesture: React.HTMLAttributes<HTMLDivElement> | null;
}

/** Modern promo card: photo on top, period strip underneath, no black frame.
 *  Same data and handlers as the classic hero; presentation only. */
function PromoHeroModern({
  slides, images, activeImage, activeRef, fade, subtitle, rankLabel, canExpand, expanded, paused, reducedMotion,
  period, onPeriodChange, onRankTap, onSwipe, interactive, border, borderWinner, borderClosing, borderPaused,
  decorated, gesture,
}: PromoHeroModernProps) {
  const pill = 'flex h-8 items-center rounded-full bg-card shadow-sm';
  return (
    <div data-promo-border-space data-decorated={decorated || undefined} className="min-w-0 w-full overflow-visible">
    <div data-promo-hero data-promo-modern className={cn('relative w-full overflow-visible rounded-3xl bg-card shadow-md', PROMO_HERO_HEIGHT_CLASS)}>
      {/* Photo layers (crossfade), above the period strip */}
      <div
        className={cn('pointer-events-none absolute inset-x-0 top-0 overflow-hidden rounded-t-[inherit]', !activeImage && 'bg-primary')}
        style={{ bottom: STRIP_H }}
      >
        {images.map(url => (
          <img key={url} src={url} alt="" aria-hidden loading="lazy" draggable={false}
            className={cn('absolute inset-0 h-full w-full select-none object-cover scale-[1.12] transition-opacity', fade, url === activeImage ? 'opacity-100' : 'opacity-0')} />
        ))}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,hsl(var(--promo-shade)/0.35)_0%,hsl(var(--promo-shade)/0)_40%,hsl(var(--promo-shade)/0)_100%)]" />
      </div>
      <PromoBorderOverlay border={border} winner={borderWinner} closing={borderClosing} paused={borderPaused ?? paused} reducedMotion={reducedMotion} />

      {/* Photo gesture layer (long-press pauses, swipe changes item) */}
      {gesture && (
        <div className="absolute inset-x-0 top-0 touch-pan-y select-none [-webkit-touch-callout:none]" style={{ bottom: STRIP_H }} {...gesture} />
      )}

      {/* Top-left: item slider. Top-right: rank. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        {subtitle ? (
          <div
            data-promo-slider
            className={cn(pill, 'pointer-events-auto min-w-0 max-w-[65%] gap-0.5 px-0.5')}
          >
            {slides.length > 1 && (
              <button type="button" disabled={!interactive} aria-label="Previous item" onClick={() => onSwipe?.('prev')}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-primary hover:bg-muted">
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            <span key={`sub-${activeRef}`} className={cn('min-w-0 truncate px-1.5 text-center text-[13px] font-bold tabular-nums text-foreground', slides.length <= 1 && 'px-3', !reducedMotion && 'animate-in fade-in duration-300')}>
              {subtitle}
            </span>
            {slides.length > 1 && (
              <button type="button" disabled={!interactive} aria-label="Next item" onClick={() => onSwipe?.('next')}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-primary hover:bg-muted">
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : <span />}
        {canExpand ? (
          <button
            type="button"
            disabled={!interactive}
            onClick={onRankTap}
            aria-expanded={expanded}
            aria-label={`Rank ${rankLabel}. ${expanded ? 'Hide' : 'Show'} ranking`}
            className={cn(pill, 'pointer-events-auto relative shrink-0 after:absolute after:-inset-y-1.5 after:inset-x-0')}
          >
            <span className="flex h-full items-center gap-1.5 rounded-full bg-primary/15 pl-3 pr-2 text-[13px] font-bold tabular-nums text-primary">
              <Trophy className="h-3.5 w-3.5" />
              {rankLabel}
              <span className="h-3.5 w-px bg-primary/30" />
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </span>
          </button>
        ) : (
          <span className={cn(pill, 'shrink-0')}>
            <span className="flex h-full items-center gap-1.5 rounded-full bg-primary/15 px-3 text-[13px] font-bold tabular-nums text-primary">
              <Trophy className="h-3.5 w-3.5" />
              {rankLabel}
            </span>
          </span>
        )}
      </div>

      {/* Autoplay paused: small badge at the photo's bottom-right */}
      {paused && (
        <span aria-label="Autoplay paused" className="pointer-events-none absolute right-3 flex h-6 w-6 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm"
          style={{ bottom: STRIP_H + 12 }}>
          <Pause className="h-3 w-3" />
        </span>
      )}

      {/* Period strip: edge to edge under the photo */}
      <div className="absolute inset-x-0 bottom-0 flex items-center rounded-b-[inherit] border-t border-border bg-card px-2" style={{ height: STRIP_H }}>
        <SegmentedControl
          value={period}
          onValueChange={onPeriodChange}
          options={PROMO_PERIOD_OPTIONS}
          variant="primary"
          fullWidth
          aria-label="Period"
          className="h-8 bg-transparent shadow-none"
          itemClassName="relative px-1 text-[13px] md:text-[13px] after:absolute after:-inset-y-1.5 after:inset-x-0"
        />
      </div>
    </div>
    </div>
  );
}
