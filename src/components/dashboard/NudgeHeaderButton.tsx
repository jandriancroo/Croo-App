// iPad/desktop home for Quick Nudge: header icon with a late-count badge that opens the shared Nudge list.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { NudgeTapIcon } from '@/components/icons/NudgeTapIcon';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { NudgeListPanel, useNudgeList } from '@/components/dashboard/NudgeSection';
import { cn } from '@/lib/utils';
import { useDuo } from '@/hooks/useDuo';

export interface NudgeHeaderHandle {
  toggle: () => void;
}

export const NudgeHeaderButton = forwardRef<NudgeHeaderHandle, {
  locationId: string | null | undefined;
  iconOnly?: boolean;
  nativeOnly?: boolean;
  onLateCountChange?: (count: number) => void;
}>(function NudgeHeaderButton({ locationId, iconOnly = false, nativeOnly = false, onLateCountChange }, ref) {
  const [open, setOpen] = useState(false);
  const duo = useDuo();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { data: items = [], isLoading } = useNudgeList(locationId, true);
  const late = items.filter((i) => i.group === 'overdue').length;
  useImperativeHandle(ref, () => ({ toggle: () => setOpen((current) => !current) }), []);
  useEffect(() => { onLateCountChange?.(late); }, [late, onLateCountChange]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        tabIndex={nativeOnly ? -1 : undefined}
        aria-hidden={nativeOnly || undefined}
        onClick={() => setOpen(duo.isOpen ? !open : true)}
        className={cn(
          'relative flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-white/15 hover:bg-white/25 active:scale-95 transition-all duration-200',
          iconOnly ? 'w-9 px-0' : 'px-3.5 md:min-w-[7.5rem]',
          nativeOnly && 'duo-native-nudge-trigger',
        )}
        aria-label={late > 0 ? `Nudge, ${late} late` : 'Nudge'}
      >
        <span className="flex h-5 w-5 items-center justify-center"><NudgeTapIcon size={20} /></span>
        {!iconOnly && <span className="text-sm font-bold text-white tracking-tight hidden md:inline">Nudge</span>}
        {late > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[hsl(var(--status-overdue))] text-[11px] font-extrabold leading-[18px] text-center text-primary-foreground tabular-nums">
            {late > 99 ? '99+' : late}
          </span>
        )}
      </button>
      <Sheet open={open} onOpenChange={setOpen} modal={!duo.isOpen}>
        <SheetContent
          side="right"
          className={cn('w-full sm:max-w-md overflow-y-auto', duo.isDuo && 'duo-slide', duo.isOpen && 'duo-nudge-panel',
            // Desktop/iPad: same right-edge drawer as Inbox and Ask Theo (420, flush right, rounded left, teal header).
            !duo.isDuo && 'desk-drawer my-3 h-[calc(100vh-1.5rem)] w-[420px] sm:max-w-[420px] rounded-l-[22px] rounded-r-none border-r-0 p-0 [&>button.absolute]:right-5 [&>button.absolute]:top-5 [&>button.absolute]:bg-white/20 [&>button.absolute]:text-white [&>button.absolute:hover]:bg-white/30')}
          onInteractOutside={(event) => {
            // The non-modal Duo trigger toggles itself; avoid closing twice on that press.
            if (duo.isOpen && event.target instanceof Node && triggerRef.current?.contains(event.target)) {
              event.preventDefault();
            }
          }}
        >
          <SheetHeader className={cn('mb-3', duo.isOpen && 'pr-12', !duo.isDuo && 'mb-0 bg-primary px-6 pb-5 pt-6 pr-14')}><SheetTitle className={cn(!duo.isDuo && 'text-white')}>Nudge</SheetTitle></SheetHeader>
          {open && (duo.isDuo
            ? <NudgeListPanel locationId={locationId} items={items} isLoading={isLoading} />
            : <div className="px-6 py-4"><NudgeListPanel locationId={locationId} items={items} isLoading={isLoading} /></div>)}
        </SheetContent>
      </Sheet>
    </>
  );
});
