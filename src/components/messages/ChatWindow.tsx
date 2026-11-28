import { forwardRef, useCallback, useEffect, useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Settings, Trash2, Megaphone, Users, Loader2, ChevronDown, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { isSameDay } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { Virtuoso } from 'react-virtuoso';
import { GroupSettingsDialog } from './GroupSettingsDialog';
import { AnnouncementStats } from './AnnouncementStats';

import { DateSeparator } from './DateSeparator';
import { MemoizedMessageBubble } from './MemoizedMessageBubble';
import { IMessageInput } from './iMessageInput';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog';
import { useChatWindowData, type ChatDetails } from '@/hooks/useChatWindowData';
import { useChatActions } from '@/hooks/useChatActions';
import { useQuery } from '@tanstack/react-query';
import { canDeleteChatMessage } from '@/lib/chatMessages';
import type { Message } from '@/hooks/useChatWindowData';

const MobileScroller = forwardRef<HTMLDivElement, React.HTMLProps<HTMLDivElement>>((props, ref) => (
  <div
    ref={ref}
    {...props}
    style={{
      ...props.style,
      overscrollBehavior: 'contain',
      WebkitOverflowScrolling: 'touch',
      touchAction: 'pan-y',
    }}
  />
));

interface ChatWindowProps {
  chatId: string;
  chatDetails: ChatDetails | null;
  onChatDeleted: () => void;
  onChatUpdated: () => void;
  focusMessageId?: string | null;
  onFocusMessageHandled?: () => void;
}

export function ChatWindow({ chatId, chatDetails, onChatDeleted, onChatUpdated, focusMessageId, onFocusMessageHandled }: ChatWindowProps) {
  const data = useChatWindowData(chatId, chatDetails, focusMessageId, onFocusMessageHandled);
  const {
    currentUserId, isAdmin,
    messages, messagesLoading,
    replyToMessage, setReplyToMessage,
    settingsOpen, setSettingsOpen,
    deleteDialogOpen, setDeleteDialogOpen,
    viewingImage, setViewingImage,
    signedAttachmentUrls,
    hasMoreEarlier, loadingEarlier,
    showNewMessageBubble, newMessageCount,
    newMessage, setNewMessage,
    sending, setSending,
    uploading, setUploading,
    firstItemIndex,
    virtuosoRef,
    isScrolledUp, setIsScrolledUp,
    scrollToBottom, loadEarlierMessages,
  } = data;

  const actions = useChatActions({
    chatId,
    newMessage,
    setNewMessage,
    replyToMessage,
    setReplyToMessage,
    setSending,
    setUploading,
    scrollToBottom,
    onChatDeleted,
  });

  const [deleteMessage, setDeleteMessage] = useState<Message | null>(null);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  useEffect(() => { setDeleteMessage(null); setRemovedIds(new Set()); }, [chatId]);
  const displayMessages = useMemo(() => messages.map(m => removedIds.has(m.id)
    ? { ...m, is_deleted_for_everyone: true, content: null, attachment_url: null, attachment_type: null } : m), [messages, removedIds]);
  const senderIds = useMemo(() => Array.from(new Set(messages.map(m => m.sender_id))).sort(), [messages]);
  const { data: senderRoles } = useQuery({
    queryKey: ['chat-sender-roles', chatId, currentUserId, senderIds],
    enabled: isAdmin && !!currentUserId && !chatDetails?.is_announcement && senderIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_roles').select('user_id, role').in('user_id', senderIds);
      if (error) throw error;
      const roles: Record<string, string[]> = Object.fromEntries(senderIds.map(id => [id, []]));
      for (const row of data ?? []) roles[row.user_id]?.push(row.role);
      return roles;
    },
  });
  const requestDelete = useCallback((m: Message) => {
    if (canDeleteChatMessage({ isOwnMessage: m.sender_id === currentUserId, canUnsend: isAdmin,
      isAnnouncement: !!chatDetails?.is_announcement, isPending: m.isPending,
      isDeleted: removedIds.has(m.id), senderRoles: senderRoles?.[m.sender_id] })) setDeleteMessage(m);
  }, [currentUserId, isAdmin, chatDetails?.is_announcement, removedIds, senderRoles]);
  const confirmDeleteMessage = async () => {
    if (!deleteMessage || deletingMessage) return;
    setDeletingMessage(true);
    try {
      const ok = await actions.handleUnsendMessage(deleteMessage.id, deleteMessage.sender_id !== currentUserId);
      if (ok) {
        setRemovedIds(prev => new Set([...prev, deleteMessage.id]));
        setDeleteMessage(null);
      }
    } finally { setDeletingMessage(false); }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      {chatDetails && (
        <div className="border-b border-border p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                {chatDetails.is_announcement ? (
                  <AvatarFallback className="bg-primary/10">
                    <Megaphone className="h-5 w-5 text-primary" />
                  </AvatarFallback>
                ) : chatDetails.is_group ? (
                  <>
                    <AvatarImage src={chatDetails.group_image_url || undefined} />
                    <AvatarFallback><Users className="h-5 w-5" /></AvatarFallback>
                  </>
                ) : (
                  <>
                    <AvatarImage src={chatDetails.group_image_url || undefined} />
                    <AvatarFallback>{chatDetails.title?.charAt(0) || 'C'}</AvatarFallback>
                  </>
                )}
              </Avatar>
              <div>
                <h3 className="font-semibold">{chatDetails.title || 'Chat'}</h3>
                {chatDetails.is_announcement ? (
                  <p className="text-xs text-muted-foreground">📢 Announcement</p>
                ) : chatDetails.is_group ? (
                  <p className="text-xs text-muted-foreground">Group Chat</p>
                ) : null}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                title="Mark all as read"
                onClick={async () => {
                  scrollToBottom();
                  if (currentUserId && chatId) {
                    const { error } = await supabase
                      .from('chat_members')
                      .update({ last_read_at: new Date().toISOString() })
                      .eq('chat_id', chatId)
                      .eq('user_id', currentUserId);
                    if (error) {
                      toast.error('Could not mark as read');
                    } else {
                      toast.success('Marked as read');
                    }
                  }
                }}
              >
                <CheckCheck className="h-4 w-4 mr-2" />
                <span className="hidden sm:inline">Mark all as read</span>
                <span className="sm:hidden">Mark read</span>
              </Button>
              {chatDetails.is_group && isAdmin && (
                <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}>
                  <Settings className="h-4 w-4" />
                </Button>
              )}
              {!chatDetails.is_group && isAdmin && (
                <Button variant="ghost" size="sm" onClick={() => setDeleteDialogOpen(true)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Messages - Virtualized */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {/* Scroll to bottom + mark as read button */}
        {isScrolledUp && displayMessages.length > 0 && (
          <Button variant="ghost" size="icon"
            onClick={() => {
              scrollToBottom();
              // Mark chat as read optimistically
              if (data.currentUserId && chatId) {
                supabase
                  .from('chat_members')
                  .update({ last_read_at: new Date().toISOString() })
                  .eq('chat_id', chatId)
                  .eq('user_id', data.currentUserId)
                  .then();
              }
            }}
            className="[&_svg]:size-auto absolute bottom-4 right-4 z-20 bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:bg-primary/90"
          >
            {showNewMessageBubble && newMessageCount > 0 ? (
              <span className="text-xs font-bold">{newMessageCount > 99 ? '99+' : newMessageCount}</span>
            ) : (
              <ChevronDown className="h-5 w-5" />
            )}
          </Button>
        )}
        
        {messagesLoading && messages.length === 0 && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {displayMessages.length > 0 && (
          <Virtuoso
            ref={virtuosoRef}
            data={displayMessages}
            totalCount={displayMessages.length}
            firstItemIndex={firstItemIndex}
            initialTopMostItemIndex={displayMessages.length - 1}
            followOutput={(isAtBottom) => isAtBottom ? 'smooth' : false}
            alignToBottom
            overscan={400}
            increaseViewportBy={{ top: 200, bottom: 200 }}
            
            atBottomStateChange={(atBottom) => {
              setIsScrolledUp(!atBottom);
              data.isNearBottomRef.current = atBottom;
            }}
            components={{
              Scroller: MobileScroller,
              Header: () => (
                <div className="flex justify-center py-3">
                  {hasMoreEarlier ? (
                    loadingEarlier ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading...
                      </div>
                    ) : (
                      <button
                        onClick={loadEarlierMessages}
                        className="text-sm text-primary font-medium px-4 py-1.5 rounded-full bg-primary/10 hover:bg-primary/15 active:bg-primary/20 transition-colors"
                      >
                        Load older messages
                      </button>
                    )
                  ) : (
                    <span className="text-xs text-muted-foreground/50">Beginning of conversation</span>
                  )}
                </div>
              ),
            }}
            className="h-full"
            itemContent={(virtualIndex, message) => {
              const isOwnMessage = currentUserId && message.sender_id === currentUserId;
              const arrayIndex = virtualIndex - firstItemIndex;
               
              const messageDate = new Date(message.created_at);
              const prevMessage = arrayIndex > 0 ? displayMessages[arrayIndex - 1] : null;
              const nextMessage = arrayIndex < displayMessages.length - 1 ? displayMessages[arrayIndex + 1] : null;
              const showDateSeparator = !prevMessage || !isSameDay(messageDate, new Date(prevMessage.created_at));
              
              const prevSameSender = prevMessage && prevMessage.sender_id === message.sender_id && 
                isSameDay(new Date(prevMessage.created_at), messageDate);
              const nextSameSender = nextMessage && nextMessage.sender_id === message.sender_id &&
                isSameDay(new Date(nextMessage.created_at), messageDate);
              
              const isFirstInCluster = !prevSameSender || showDateSeparator;
              const isLastInCluster = !nextSameSender;
              const showAvatar = isLastInCluster && !isOwnMessage;
              const showName = isFirstInCluster && !isOwnMessage;
              
              return (
                <div id={`msg-${message.id}`} className={`py-0.5 px-4 sm:px-6 transition-colors ${message.isNew ? 'animate-fade-in' : ''}`}>
                  {showDateSeparator && <DateSeparator date={messageDate} />}
                  <MemoizedMessageBubble
                    message={message}
                    isOwnMessage={!!isOwnMessage}
                    showAvatar={showAvatar}
                    showName={showName}
                    isFirstInCluster={isFirstInCluster}
                    isLastInCluster={isLastInCluster}
                    chatId={chatId}
                    currentUserId={currentUserId}
                    isAnnouncement={chatDetails?.is_announcement || false}
                    isGroupChat={chatDetails?.is_group || false}
                    canUnsend={isAdmin}
                    signedAttachmentUrl={signedAttachmentUrls[message.id]}
                    onReaction={actions.handleReaction}
                    onReply={setReplyToMessage}
                    onImageClick={setViewingImage}
                    senderRoles={senderRoles?.[message.sender_id]}
                    onDelete={requestDelete}
                    sending={sending}
                  />
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Announcement Stats */}
      {chatDetails?.is_announcement && isAdmin && (
        <div className="px-4 pb-2 opacity-60">
          <div className="scale-90 origin-bottom">
            <AnnouncementStats chatId={chatId} announcementTitle={chatDetails.title || undefined} />
          </div>
        </div>
      )}

      {/* Input */}
      {!chatDetails?.is_announcement && (
        <IMessageInput
          value={newMessage}
          onChange={setNewMessage}
          onSend={actions.handleSend}
          onFileUpload={actions.handleFileUpload}
          onGifSelect={actions.handleGifSelect}
          chatId={chatId}
          disabled={sending}
          uploading={uploading}
          replyTo={replyToMessage}
          onCancelReply={() => setReplyToMessage(null)}
        />
      )}

      {/* Delete Confirmation */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="duo-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this chat and all its messages. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={actions.handleDeleteChat} className="bg-destructive text-destructive-foreground">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteMessage} onOpenChange={open => { if (!open && !deletingMessage) setDeleteMessage(null); }}>
        <AlertDialogContent className="duo-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete message for everyone?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Everyone in this chat will see "message removed". This can't be undone.</p>
                <p className="truncate rounded bg-muted px-2 py-1 text-xs">{deleteMessage?.content || (deleteMessage?.attachment_url ? 'Attachment' : 'Message')}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingMessage}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={deletingMessage} onClick={e => { e.preventDefault(); void confirmDeleteMessage(); }} className="bg-destructive text-destructive-foreground">
              {deletingMessage ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete for everyone'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Group Settings */}
      {chatDetails?.is_group && (
        <GroupSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          chatId={chatId}
          chatTitle={chatDetails.title || ''}
          groupImageUrl={chatDetails.group_image_url}
          onUpdate={onChatUpdated}
          canDelete={isAdmin}
          onRequestDelete={() => {
            setSettingsOpen(false);
            setDeleteDialogOpen(true);
          }}
        />
      )}


      {/* Image Viewer */}
      <Dialog open={!!viewingImage} onOpenChange={() => setViewingImage(null)}>
        <DialogContent className="duo-viewer max-w-[95vw] max-h-[95vh] p-2 bg-black/90 border-none">
          {viewingImage && (
            <img
              src={viewingImage}
              alt="Full size attachment"
              className="w-full h-full object-contain max-h-[90vh]"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
