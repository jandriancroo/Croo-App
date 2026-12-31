// Super-admin "Support chats" opened from Settings: the same slide-up Inbox shell the DMs use
// (bottom sheet on phone, right panel on desktop), with no tab bar. The ticket panel inside is unchanged logic.
import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';

const SupportChatPanel = lazy(() =>
  import('@/components/support/SupportChatPanel').then((m) => ({ default: m.SupportChatPanel })),
);

export function SupportInboxSheet({ open, onOpenChange, docked = false }: { open: boolean; onOpenChange: (o: boolean) => void; docked?: boolean }) {
  const isMobile = useIsMobile();
  if (docked) {
    // Duo open mode: the chat list lives in the right pane; a conversation slides over it.
    return (
      <aside className="duo-tasks-dock duo-support-dock">
        <h2 className="duo-set-h">Support chats</h2>
        <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
          <SupportChatPanel chatAsSlide />
        </Suspense>
      </aside>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        className={isMobile
          ? 'h-[92vh] p-0 flex flex-col rounded-t-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground'
          : 'desk-drawer w-[520px] sm:max-w-[520px] p-0 gap-0 flex flex-col my-3 h-[calc(100vh-1.5rem)] rounded-l-[22px] rounded-r-none border border-r-0 shadow-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground'}
      >
        <SheetHeader className="px-4 pt-4 pb-3 border-b border-primary-foreground/10 shrink-0 bg-primary text-primary-foreground">
          <SheetTitle className="pr-8 text-left text-lg text-primary-foreground">Support chats</SheetTitle>
        </SheetHeader>
        <div className="flex-1 min-h-0 flex flex-col">
          {open && (
            <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
              <SupportChatPanel />
            </Suspense>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
