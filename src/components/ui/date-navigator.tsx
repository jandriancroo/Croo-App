import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DateNavigatorProps {
  onPrev: () => void;
  onNext: () => void;
  label: string;
  sublabel?: string;
  canGoNext?: boolean;
  canGoPrev?: boolean;
  className?: string;
  /** When true, makes the navigator slightly narrower (90%) - use when there's a row above it */
  narrow?: boolean;
  /** When true, left-aligns on md+ screens (for schedule page) */
  leftAlignOnDesktop?: boolean;
  /** Visual style: 'solid' (teal fill, default) or 'subtle' (neutral outlined) */
  variant?: 'solid' | 'subtle' | 'card';
  /** Optional: makes the center label a plain button with a single down chevron (no fill, no menu). */
  onLabelClick?: () => void;
  labelAriaLabel?: string;
}

export function DateNavigator({ 
  onPrev, 
  onNext, 
  label,
  sublabel,
  canGoNext = true,
  canGoPrev = true,
  className,
  narrow = false,
  leftAlignOnDesktop = false,
  variant = 'solid',
  onLabelClick,
  labelAriaLabel,
}: DateNavigatorProps) {
  const isSubtle = variant === 'subtle';
  const isCard = variant === 'card';
  const arrowClasses = isCard
    ? "h-10 w-10 p-0 text-primary hover:bg-foreground/[0.06] hover:text-primary rounded-[10px]"
    : isSubtle
    ? "h-10 w-10 p-0 text-muted-foreground hover:bg-muted hover:text-foreground disabled:text-muted-foreground/40 rounded-md"
    : "h-11 w-11 p-0 text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground disabled:text-primary-foreground/50 rounded-[10px]";
  return (
    <div className={cn(
      "flex justify-center",
      leftAlignOnDesktop && "md:justify-start",
      narrow && "px-[5%]",
      className
    )}>
      <div className={cn(
        isCard
          ? "w-full flex items-center justify-between h-11 rounded-xl bg-card px-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
          : isSubtle
          ? "inline-flex items-center justify-between rounded-lg border border-border bg-background px-1.5 py-0.5 gap-0.5"
          : "inline-flex items-center justify-between bg-primary rounded-xl px-1 py-0.5 min-h-12 gap-1",
        className?.includes("w-full") && "w-full"
      )}>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={onPrev}
          disabled={!canGoPrev}
          className={arrowClasses}
        >
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <div className="text-center px-1">
          {onLabelClick ? (
            <button
              type="button"
              onClick={onLabelClick}
              aria-label={labelAriaLabel}
              data-testid="date-navigator-label-toggle"
              className="inline-flex items-center justify-center gap-1 bg-transparent border-0 p-0 shadow-none hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
            >
              <span className={cn(
                "whitespace-nowrap font-semibold",
                isCard ? "text-base text-foreground" : isSubtle ? "text-sm md:text-base text-foreground tracking-tight" : "text-base md:text-lg text-primary-foreground"
              )}>{label}</span>
              {sublabel && (
                <span className={cn("text-sm ml-1", isSubtle ? "text-muted-foreground" : "text-primary-foreground/80")}>{sublabel}</span>
              )}
              <ChevronDown
                aria-hidden="true"
                className={cn("h-4 w-4 shrink-0", isCard || isSubtle ? "text-foreground/80" : "text-primary-foreground/90")}
              />
            </button>
          ) : (
          <>
          <span className={cn(
            "whitespace-nowrap font-semibold",
            isCard ? "text-base text-foreground" : isSubtle ? "text-sm md:text-base text-foreground tracking-tight" : "text-base md:text-lg text-primary-foreground"
          )} style={isSubtle ? { fontVariantNumeric: 'tabular-nums' } : undefined}>{label}</span>
          {sublabel && (
            <span className={cn("text-sm ml-1", isSubtle ? "text-muted-foreground" : "text-primary-foreground/80")}>{sublabel}</span>
          )}
          </>
          )}
        </div>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={onNext} 
          disabled={!canGoNext}
          className={arrowClasses}
        >
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>
    </div>
  );
}
