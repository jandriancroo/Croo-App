import { useState, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { ensureHiringConversation } from '@/lib/hiring/interviewActions';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { MessageCircle, Briefcase, ArrowLeft, Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ChatList } from '@/components/messages/ChatList';
import { ChatWindow } from '@/components/messages/ChatWindow';
import { NewChatDialog } from '@/components/messages/NewChatDialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { HiringChatList } from '@/components/messages/HiringChatList';
import { HiringChatPanel } from '@/components/hiring/HiringChatPanel';
import { ChatSearch } from '@/components/messages/ChatSearch';
import { useMessagesData } from '@/hooks/useMessagesData';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDuo } from '@/hooks/useDuo';
import { useCanAccessHiring } from '@/hooks/useCanAccessHiring';

type Step = 'dms' | 'hiring';

interface DmPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Deep link target (e.g. from a push notification): opens straight into this chat. */
  initialChatId?: string | null;
  /** Deep link target: opens straight into this application's hiring thread. */
  initialHiringApplicationId?: string | null;
  /** Deep link: message to scroll to inside initialChatId (chat push). */
  focusMessageId?: string | null;
  onFocusMessageHandled?: () => void;
  /** Duo open mode: render the inbox docked in the right half instead of as a sheet. */
  docked?: boolean;
}

export function DmPanel({ open, onOpenChange, initialChatId, initialHiringApplicationId, focusMessageId, onFocusMessageHandled, docked = false }: DmPanelProps) {
  const data = useMessagesData();
  const duo = useDuo();
  const isMobile = useIsMobile() && !duo.isDuo;
  const {
    currentUserId, currentLocation, isAdmin, isManager, isSuperAdmin,
    showHiringTab: managesHiring,
    chats, selectedChatId, setSelectedChatId,
    isNewChatOpen, setIsNewChatOpen,
    loading, roleLoading,
    selectedHiringConversation, setSelectedHiringConversation,
    pendingHiringApplicationId, setPendingHiringApplicationId,
    fetchChats, handleTogglePin,
  } = data;
  // Hiring chats live on the Hiring page. The Inbox keeps them only for managers who can't open it.
  const access = useCanAccessHiring();
  const showHiringTab = managesHiring && !access.loading && !access.canAccess;

  // Duo action button: New DM
  useEffect(() => {
    const h = () => setIsNewChatOpen(true);
    window.addEventListener('open-new-dm', h);
    return () => window.removeEventListener('open-new-dm', h);
  }, [setIsNewChatOpen]);

  // DM-scoped search, independent of feed viewMode
  const [dmSearch, setDmSearch] = useState('');
  const dmChats = useMemo(() => {
    const base = chats.filter(c => !c.is_announcement);
    const q = dmSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(c =>
      (c.title ?? '').toLowerCase().includes(q) ||
      (c.messagePreview ?? '').toLowerCase().includes(q)
    );
  }, [chats, dmSearch]);

  const steps = useMemo<{ id: Step; label: string; icon: LucideIcon }[]>(() => [
    { id: 'dms', label: "DM's", icon: MessageCircle },
    ...(showHiringTab ? [{ id: 'hiring' as Step, label: 'Hiring', icon: Briefcase }] : []),
  ], [showHiringTab]);

  const [step, setStep] = useState<Step>('dms');

  useEffect(() => {
    if (!steps.some(source => source.id === step)) setStep('dms');
  }, [step, steps]);

  // Reset detail view when panel closes
  useEffect(() => {
    if (!open) {
      setSelectedChatId(null);
      setSelectedHiringConversation(null);
    }
  }, [open, setSelectedChatId, setSelectedHiringConversation]);

  // Deep link: when opened with a target chat id, jump straight into that thread.
  useEffect(() => {
    if (open && initialChatId) {
      setStep('dms');
      setSelectedChatId(initialChatId);
    }
  }, [open, initialChatId, setSelectedChatId]);

  // Deep link: /messages?tab=hiring&applicationId=<id> → open that hiring thread directly.
  const hiringHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { hiringHandledRef.current = null; return; }
    if (!initialHiringApplicationId || hiringHandledRef.current === initialHiringApplicationId) return;
    if (loading || roleLoading || access.loading) return; // wait until role/tab visibility is known
    hiringHandledRef.current = initialHiringApplicationId;
    if (!showHiringTab) {
      toast.error("You don't have access to hiring chat");
      setStep('dms');
      return;
    }
    const appId = initialHiringApplicationId;
    setStep('hiring');
    (async () => {
      try {
        const conv = await ensureHiringConversation(appId);
        const { data: app, error } = await supabase
          .from('job_applications')
          .select('full_name')
          .eq('id', appId)
          .maybeSingle();
        if (error) throw error;
        setSelectedHiringConversation({
          id: conv.id,
          application_id: appId,
          application: { full_name: app?.full_name || 'Applicant' },
        } as any);
      } catch (err: any) {
        console.error('Hiring deep link failed:', err);
        toast.error(err?.message ? `Couldn't open hiring chat: ${err.message}` : "Couldn't open hiring chat");
      }
    })();
  }, [open, initialHiringApplicationId, loading, showHiringTab, setSelectedHiringConversation]);

  // DM list panel (also used as base for mobile stepper)
  const dmListPanel = (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <ChatList
        chats={dmChats}
        selectedChatId={selectedChatId}
        onSelectChat={setSelectedChatId}
        onTogglePin={handleTogglePin}
        loading={loading}
        searchQuery={dmSearch}
        currentUserId={currentUserId}
      />
      <div className="p-2 border-t border-border">
        <ChatSearch onSearch={setDmSearch} placeholder="Search chats..." />
      </div>
      <Button
        size="icon"
        onClick={() => setIsNewChatOpen(true)}
        className="duo-hide-fab absolute bottom-16 right-3 h-11 w-11 rounded-full shadow-lg"
        aria-label="New chat"
      >
        <Plus className="h-5 w-5" />
      </Button>
    </div>
  );

  const dmDetail = selectedChatId ? (
    <div className="flex flex-col h-full">
      <div className="flex-1 min-h-0">
        <ChatWindow
          chatId={selectedChatId}
          chatDetails={chats.find(c => c.id === selectedChatId) || null}
          onChatDeleted={() => { setSelectedChatId(null); fetchChats(); }}
          onChatUpdated={fetchChats}
          focusMessageId={focusMessageId && selectedChatId === initialChatId ? focusMessageId : null}
          onFocusMessageHandled={onFocusMessageHandled}
          onBack={() => { setSelectedChatId(null); fetchChats(); }}
        />
      </div>
    </div>
  ) : null;

  const hiringPanel = (
    <div className="flex flex-col h-full">
      {selectedHiringConversation ? (
        <>
          <div className="flex items-center gap-1 px-1 py-1 border-b border-border shrink-0">
            <Button variant="ghost" size="sm" onClick={() => setSelectedHiringConversation(null)}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h3 className="text-sm font-semibold truncate">
              {selectedHiringConversation.application?.full_name || 'Applicant'}
            </h3>
          </div>
          <div className="flex-1 min-h-0">
            <HiringChatPanel
              applicationId={selectedHiringConversation.application_id}
              applicantName={selectedHiringConversation.application?.full_name || 'Applicant'}
              onConversationDeleted={() => setSelectedHiringConversation(null)}
            />
          </div>
        </>
      ) : (
        <HiringChatList
          onSelectConversation={(conv) => {
            setSelectedHiringConversation(conv);
            setPendingHiringApplicationId(null);
          }}
          selectedId={selectedHiringConversation?.id}
          autoSelectApplicationId={pendingHiringApplicationId}
        />
      )}
    </div>
  );

  const body = (
    <div className="flex-1 min-h-0 flex flex-col">
      {step === 'dms' && (selectedChatId ? dmDetail : dmListPanel)}
      {step === 'hiring' && hiringPanel}
    </div>
  );

  const headerEl = (
          <SheetHeader className={`px-4 pt-4 pb-3 border-b shrink-0 ${duo.isDuo ? "duo-inbox-head border-border bg-background text-foreground" : "border-primary-foreground/10 bg-primary text-primary-foreground"}`}>
            <SheetTitle className={`pr-8 text-left text-lg ${duo.isDuo ? "" : "text-primary-foreground"}`}>Inbox</SheetTitle>
            {steps.length > 1 && duo.isDuo && (
              <SegmentedControl className="mt-2 duo-inbox-seg" aria-label="Inbox source" value={step} onValueChange={(v) => setStep(v as Step)} options={steps.map(x => ({ value: x.id, label: x.label }))} />
            )}
            {steps.length > 1 && !duo.isDuo && (
              <div className="mt-2 grid w-full items-center gap-1 rounded-full bg-primary-foreground/10 p-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} role="tablist" aria-label="Inbox source">
                {steps.map(source => {
                  const SourceIcon = source.icon;
                  const selected = source.id === step;
                  return (
                    <Button
                      key={source.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      variant="ghost"
                      size="sm"
                      onClick={() => setStep(source.id)}
                      className={`h-10 min-w-0 rounded-full px-2 text-sm ${selected ? 'bg-background text-foreground shadow-sm hover:bg-background hover:text-foreground' : 'text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground'}`}
                    >
                      <SourceIcon className="h-4 w-4 shrink-0" />
                      <span className="whitespace-nowrap">{source.label}</span>
                    </Button>
                  );
                })}
              </div>
            )}
          </SheetHeader>
  );
  const dockedHeaderEl = (
          <div className={`px-4 pt-4 pb-3 border-b shrink-0 ${duo.isDuo ? "duo-inbox-head border-border bg-background text-foreground" : "border-primary-foreground/10 bg-primary text-primary-foreground"}`}>
            <h2 className={`pr-8 text-left text-lg ${duo.isDuo ? "" : "text-primary-foreground"}`}>Inbox</h2>
            {steps.length > 1 && duo.isDuo && (
              <SegmentedControl className="mt-2 duo-inbox-seg" aria-label="Inbox source" value={step} onValueChange={(v) => setStep(v as Step)} options={steps.map(x => ({ value: x.id, label: x.label }))} />
            )}
            {steps.length > 1 && !duo.isDuo && (
              <div className="mt-2 grid w-full items-center gap-1 rounded-full bg-primary-foreground/10 p-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} role="tablist" aria-label="Inbox source">
                {steps.map(source => {
                  const SourceIcon = source.icon;
                  const selected = source.id === step;
                  return (
                    <Button
                      key={source.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      variant="ghost"
                      size="sm"
                      onClick={() => setStep(source.id)}
                      className={`h-10 min-w-0 rounded-full px-2 text-sm ${selected ? 'bg-background text-foreground shadow-sm hover:bg-background hover:text-foreground' : 'text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground'}`}
                    >
                      <SourceIcon className="h-4 w-4 shrink-0" />
                      <span className="whitespace-nowrap">{source.label}</span>
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
  );

  return (
    <>
      {docked ? (
        <div className="duo-dm-dock flex flex-col">{dockedHeaderEl}{body}</div>
      ) : (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side={isMobile ? 'bottom' : 'right'}
          className={duo.isDuo ? 'duo-slide p-0 gap-0 flex flex-col' : isMobile ? 'h-[92vh] p-0 gap-0 flex flex-col rounded-t-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground' : 'desk-drawer w-[520px] sm:max-w-[520px] p-0 gap-0 flex flex-col my-3 h-[calc(100vh-1.5rem)] rounded-l-[22px] rounded-r-none border border-r-0 shadow-2xl overflow-hidden [&_[data-radix-dialog-close]]:text-primary-foreground'}
        >
          {headerEl}
          {body}
        </SheetContent>
      </Sheet>
      )}

      <NewChatDialog
        open={isNewChatOpen}
        onOpenChange={setIsNewChatOpen}
        onChatCreated={(chatId) => { setSelectedChatId(chatId); fetchChats(); setIsNewChatOpen(false); if (!docked && !open) onOpenChange(true); }}
        canCreateGroup={isAdmin || isManager}
        locationId={currentLocation?.id}
        locationName={currentLocation?.name}
        stores={data.stores}
      />
    </>
  );
}
