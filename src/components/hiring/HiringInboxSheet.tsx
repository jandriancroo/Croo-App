import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { ensureHiringConversation } from '@/lib/hiring/interviewActions';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { HiringChatList } from '@/components/messages/HiringChatList';
import { HiringChatPanel } from '@/components/hiring/HiringChatPanel';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDuo } from '@/hooks/useDuo';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Deep link target: opens straight into this application's thread. */
  applicationId?: string | null;
}

/** Hiring chats, opened from the chat button on the Hiring page. */
export function HiringInboxSheet({ open, onOpenChange, applicationId }: Props) {
  const duo = useDuo();
  const isMobile = useIsMobile() && !duo.isDuo;
  const [conversation, setConversation] = useState<any>(null);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!open) { setConversation(null); handled.current = null; return; }
    if (!applicationId || handled.current === applicationId) return;
    handled.current = applicationId;
    (async () => {
      try {
        const conv = await ensureHiringConversation(applicationId);
        const { data: app, error } = await supabase
          .from('job_applications')
          .select('full_name')
          .eq('id', applicationId)
          .maybeSingle();
        if (error) throw error;
        setConversation({ id: conv.id, application_id: applicationId, application: { full_name: app?.full_name || 'Applicant' } });
      } catch (err: any) {
        console.error('Hiring deep link failed:', err);
        toast.error(err?.message ? `Couldn't open hiring chat: ${err.message}` : "Couldn't open hiring chat");
      }
    })();
  }, [open, applicationId]);

  const name = conversation?.application?.full_name || 'Applicant';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        aria-describedby={undefined}
        className={duo.isDuo ? 'duo-slide p-0 gap-0 flex flex-col' : isMobile ? 'h-[92vh] p-0 gap-0 flex flex-col rounded-t-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground' : 'desk-drawer w-[520px] sm:max-w-[520px] p-0 gap-0 flex flex-col my-3 h-[calc(100vh-1.5rem)] rounded-l-[22px] rounded-r-none border border-r-0 shadow-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground'}
      >
        <SheetHeader className={`px-4 pt-4 pb-3 border-b shrink-0 ${duo.isDuo ? 'duo-inbox-head border-border bg-background text-foreground' : 'border-primary-foreground/10 bg-primary text-primary-foreground'}`}>
          <SheetTitle className={`pr-8 text-left text-lg ${duo.isDuo ? '' : 'text-primary-foreground'}`}>Hiring chats</SheetTitle>
        </SheetHeader>
        <div className="flex-1 min-h-0 flex flex-col">
          {conversation ? (
            <>
              <div className="flex items-center gap-1 px-1 py-1 border-b border-border shrink-0">
                <Button variant="ghost" size="sm" aria-label="Back to hiring chats" onClick={() => setConversation(null)}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <h3 className="text-sm font-semibold truncate">{name}</h3>
              </div>
              <div className="flex-1 min-h-0">
                <HiringChatPanel
                  applicationId={conversation.application_id}
                  applicantName={name}
                  onConversationDeleted={() => setConversation(null)}
                />
              </div>
            </>
          ) : (
            <HiringChatList onSelectConversation={setConversation} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
