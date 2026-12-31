import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Pin, PinOff, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PostActionsPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  onEdit: () => void;
  onDelete: () => void;
  canEdit: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  subject?: 'post' | 'comment';
  onRestore?: () => void;
}

export function PostActionsPopover({
  open,
  onOpenChange,
  triggerRef,
  onEdit,
  onDelete,
  canEdit,
  pinned,
  onTogglePin,
  subject = 'post',
  onRestore,
}: PostActionsPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; tail: number; placeAbove: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: Event) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (popoverRef.current?.contains(t)) return;
      onOpenChange(false);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [open, onOpenChange, triggerRef]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const update = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const placeAbove = r.top > 140;
      // Keep the menu on screen when the trigger sits near an edge; the tail still points at it.
      const center = r.left + r.width / 2;
      const left = Math.max(100, Math.min(center, window.innerWidth - 100));
      setPos({
        top: placeAbove ? r.top - 8 : r.bottom + 8,
        left,
        tail: center - left,
        placeAbove,
      });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, triggerRef]);

  if (!open || !pos) return null;

  return createPortal(
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        transform: pos.placeAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
        zIndex: 2147483647,
      }}
    >
      <div
        style={{
          transformOrigin: pos.placeAbove ? '50% 100%' : '50% 0%',
          animation: 'ppb-pop 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="relative min-w-[180px] rounded-xl border bg-popover shadow-2xl"
        role="menu"
      >
        {/* Chat-bubble tail pointing at the trigger */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: `calc(50% + ${pos.tail}px)`,
            [pos.placeAbove ? 'bottom' : 'top']: -6,
            width: 12,
            height: 12,
            transform: 'translateX(-50%) rotate(45deg)',
          }}
          className="bg-popover border-r border-b"
        />
        <div className="relative overflow-hidden rounded-xl">
          {onRestore ? (
            <Button variant="ghost"
              onClick={() => { onOpenChange(false); onRestore(); }}
              className="h-auto rounded-none justify-start w-full gap-3 px-4 py-3 text-sm text-popover-foreground"
              role="menuitem"
            >
              <Undo2 className="h-4 w-4" /> Restore
            </Button>
          ) : <>
          {canEdit && (
            <Button variant="ghost"
              type="button"
              onClick={() => {
                onOpenChange(false);
                onEdit();
              }}
              className="h-auto rounded-none justify-start w-full gap-3 px-4 py-3 text-sm text-popover-foreground"
              role="menuitem"
            >
              <Pencil className="h-4 w-4" />
              {subject === 'comment' ? 'Edit' : 'Edit post'}
            </Button>
          )}
          {onTogglePin && (
            <Button variant="ghost"
              type="button"
              onClick={() => { onOpenChange(false); onTogglePin(); }}
              className="h-auto rounded-none justify-start w-full gap-3 px-4 py-3 text-sm text-popover-foreground"
              role="menuitem"
            >
              {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
              {pinned ? 'Unpin post' : 'Pin to top'}
            </Button>
          )}
          <Button variant="ghost"
            type="button"
            onClick={() => {
              onOpenChange(false);
              onDelete();
            }}
            className="h-auto rounded-none justify-start w-full gap-3 px-4 py-3 text-sm text-destructive hover:text-destructive"
            role="menuitem"
          >
            <Trash2 className="h-4 w-4" />
            {subject === 'comment' ? 'Delete' : 'Delete post'}
          </Button>
          </>}
        </div>
      </div>
      <style>{`
        @keyframes ppb-pop {
          0% { opacity: 0; transform: scale(0.9); }
          100% { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>,
    document.body,
  );
}
