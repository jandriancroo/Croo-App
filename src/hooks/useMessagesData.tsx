import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getDisplayName } from '@/utils/displayName';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useUserRole } from '@/hooks/useUserRole';
import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { chatStores, storeTag, storeNames } from '@/lib/chatScope';
import { useAuth } from '@/lib/auth';
import { useIsMobile } from '@/hooks/use-mobile';
import { useChatUnreadCounts } from '@/hooks/useChatUnreadCounts';
import { onChatMarkedRead } from '@/hooks/useUnreadMessages';
import { toast } from 'sonner';
import { useAppResume } from '@/lib/appResume';

export interface Chat {
  id: string;
  title: string | null;
  is_group: boolean;
  is_announcement: boolean;
  
  created_by: string;
  created_at: string;
  updated_at: string;
  group_image_url: string | null;
  unreadCount?: number;
  messagePreview?: string;
  isPinned?: boolean;
  chat_members: Array<{
    user_id: string;
    is_pinned?: boolean;
    profiles: {
      id: string;
      full_name: string;
      profile_photo_url: string | null;
    };
  }>;
}

export type ViewMode = 'all' | 'announcements' | 'hiring' | 'support';

export function useMessagesData() {
  const { user } = useAuth();
  const { isAdmin, isManager, isSuperAdmin, loading: roleLoading } = useUserRole();
  const { currentLocation, locations } = useAppLocation();
  // Inbox lists chats from all the viewer's stores in this organization; each row is tagged with its store.
  const stores = useMemo(() => chatStores(locations ?? [], currentLocation), [locations, currentLocation]);
  const isMobile = useIsMobile();
  const showHiringTab = isAdmin || isManager;

  const [chats, setChats] = useState<Chat[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [isNewChatOpen, setIsNewChatOpen] = useState(false);
  const [isAnnouncementOpen, setIsAnnouncementOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showChatList, setShowChatList] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredChats, setFilteredChats] = useState<Chat[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('announcements');
  const [isNewActionOpen, setIsNewActionOpen] = useState(false);
  const [selectedHiringConversation, setSelectedHiringConversation] = useState<any>(null);
  const [pendingHiringApplicationId, setPendingHiringApplicationId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const urlChatIdProcessed = useRef(false);

  const currentUserId = user?.id || null;
  const { counts: unreadCounts } = useChatUnreadCounts(currentLocation?.id || null);

  const chatIdsRef = useRef<Set<string>>(new Set());
  const fetchChatsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyViewFilter = useCallback((chatList: Chat[], mode: ViewMode) => {
    if (mode === 'hiring' || mode === 'support') {
      setFilteredChats([]);
      return;
    }
    
    let filtered = chatList;
    
    
    if (mode === 'announcements') {
      filtered = filtered.filter(chat => chat.is_announcement);
    } else if (mode === 'all') {
      // Combined view: DMs + Groups (no announcements), groups auto-pinned to top
      filtered = filtered.filter(chat => !chat.is_announcement);
    }
    
    setFilteredChats(filtered);
  }, []);

  const fetchChats = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {

      let query = supabase
        .from('chats')
        .select(`
          *,
          chat_members!inner(
            user_id,
            is_pinned,
            last_read_at,
            profiles(id, full_name, nickname, profile_photo_url)
          )
        `)
        .order('updated_at', { ascending: false });

      if (currentLocation) {
        const ids = (stores.length ? stores.map((s) => s.id) : [currentLocation.id]).join(',');
        query = query.or(`location_id.in.(${ids}),location_ids.ov.{${ids}}`);
      }

      const { data, error } = await query;
      if (error) throw error;

      const userChats =
        data?.filter((chat: any) => chat.chat_members.some((m: any) => m.user_id === user.id)) || [];

      const chatIds = userChats.map((c: any) => c.id);
      chatIdsRef.current = new Set(chatIds);

      const latestPerChat = new Map<string, { id: string; sender_id: string; content: string | null; created_at: string }>();
      // One lookup per chat. A single shared limit let busy group chats use it up, so quiet
      // DMs lost their last message and showed (and sorted by) the day the chat was started.
      await Promise.all(chatIds.map(async (chatId: string) => {
        const { data: rows } = await supabase
          .from('messages')
          .select('id, sender_id, content, created_at')
          .eq('chat_id', chatId)
          .order('created_at', { ascending: false })
          .limit(1);
        if (rows?.[0]) latestPerChat.set(chatId, rows[0]);
      }));

      const chatsWithUnread = userChats.map((chat: any) => {
        const latest = latestPerChat.get(chat.id);
        const lastMessageTime = latest?.created_at || chat.updated_at;
        const raw = latest?.content || '';
        const messagePreview = raw.startsWith('SHIFT_OFFER:') ? 'Shift offered up for grabs'
          : raw.startsWith('SHARED_TASK:') ? 'Shared a task' : raw;

        const currentMember = chat.chat_members.find((m: any) => m.user_id === user.id);
        const lastReadAt = currentMember?.last_read_at;

        let unreadCount = 0;
        if (latest && latest.sender_id !== user.id) {
          const isUnread = !lastReadAt || new Date(latest.created_at) > new Date(lastReadAt);
          if (isUnread) unreadCount = 1;
        }

        let title = chat.title;
        if (!chat.is_group && !title) {
          const otherMember = chat.chat_members.find((m: any) => m.user_id !== user.id);
          title = otherMember?.profiles ? getDisplayName(otherMember.profiles.full_name, otherMember.profiles.nickname) : 'Direct Message';
        }

        const isPinned = currentMember?.is_pinned || false;

        return { ...chat, title, unreadCount, isPinned, messagePreview, updated_at: lastMessageTime, storeTag: storeTag(chat.location_ids ?? [chat.location_id], stores), storeNames: storeNames(chat.location_ids ?? [chat.location_id], stores) };
      });

      const sortedChats = chatsWithUnread
        .sort((a: any, b: any) => {
          // User-pinned chats next
          if (a.isPinned && !b.isPinned) return -1;
          if (!a.isPinned && b.isPinned) return 1;
          // Auto-pin: group chats above DMs (within same pin tier)
          if (a.is_group && !a.is_announcement && (!b.is_group || b.is_announcement)) return -1;
          if (b.is_group && !b.is_announcement && (!a.is_group || a.is_announcement)) return 1;
          // Unread chats next
          if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
          if (a.unreadCount === 0 && b.unreadCount > 0) return 1;
          return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
        });

      setChats(sortedChats);
      applyViewFilter(sortedChats, viewMode);
    } catch (error: any) {
      console.error('Error fetching chats:', error);
      toast.error('Failed to load chats');
    } finally {
      setLoading(false);
    }
  }, [currentLocation, stores, viewMode, user, applyViewFilter]);

  const debouncedFetchChats = useCallback(() => {
    if (fetchChatsTimerRef.current) return;
    fetchChatsTimerRef.current = setTimeout(() => {
      fetchChatsTimerRef.current = null;
      fetchChats();
    }, 750);
  }, [fetchChats]);

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    
    if (!query.trim()) {
      applyViewFilter(chats, viewMode);
      return;
    }

    try {
      if (!user) return;

      const { data: matchingMessages } = await supabase
        .from('messages')
        .select('chat_id, content')
        .ilike('content', `%${query}%`)
        .order('created_at', { ascending: false });

      if (!matchingMessages) {
        setFilteredChats([]);
        return;
      }

      const chatMessageMap = new Map<string, string>();
      matchingMessages.forEach(msg => {
        if (!chatMessageMap.has(msg.chat_id) && msg.content) {
          chatMessageMap.set(msg.chat_id, msg.content);
        }
      });

      const matchingChatIds = Array.from(chatMessageMap.keys());

      const modeFilteredChats = viewMode === 'announcements'
        ? chats.filter(chat => chat.is_announcement)
        : chats.filter(chat => !chat.is_announcement);

      const filtered = modeFilteredChats
        .filter(chat => 
          matchingChatIds.includes(chat.id) || 
          chat.title?.toLowerCase().includes(query.toLowerCase())
        )
        .map(chat => ({
          ...chat,
          messagePreview: chatMessageMap.get(chat.id) || undefined
        }));

      setFilteredChats(filtered);
    } catch (error) {
      console.error('Error searching chats:', error);
      toast.error('Failed to search messages');
    }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    setSearchQuery('');
    setSelectedHiringConversation(null);
    if (mode === 'hiring' || mode === 'support') {
      setSelectedChatId(null);
    } else {
      setSelectedChatId(null);
      applyViewFilter(chats, mode);
    }
  };

  const handleTogglePin = async (chatId: string, currentlyPinned: boolean) => {
    if (!currentUserId) return;
    
    try {
      const { error } = await supabase
        .from('chat_members')
        .update({ is_pinned: !currentlyPinned })
        .eq('chat_id', chatId)
        .eq('user_id', currentUserId);

      if (error) throw error;
      
      toast.success(currentlyPinned ? 'Chat unpinned' : 'Chat pinned');
      fetchChats();
    } catch (error) {
      console.error('Error toggling pin:', error);
      toast.error('Failed to update pin status');
    }
  };

  // App resume: re-fetch the list; bumping the nonce re-opens the channel (which also fetches).
  const [resumeNonce, setResumeNonce] = useState(0);
  useAppResume(() => setResumeNonce((n) => n + 1));

  // Realtime subscription + initial fetch
  useEffect(() => {
    if (currentLocation) {
      fetchChats();
    }

    const channel = supabase
      .channel(`messages-changes-${resumeNonce}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const chatId = (payload.new as any)?.chat_id as string | undefined;
          if (!chatId) return;
          if (!chatIdsRef.current.has(chatId)) return;
          debouncedFetchChats();
        }
      );
    // Read on another device: my chat_members row changes (last_read_at), so refresh the dots.
    if (user?.id) {
      channel.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_members', filter: `user_id=eq.${user.id}` },
        () => debouncedFetchChats()
      );
    }
    channel.subscribe();
    // Read on this device: clear the list dot right away.
    const stopChatRead = onChatMarkedRead((chatId) => {
      if (chatIdsRef.current.has(chatId)) debouncedFetchChats();
    });

    return () => {
      stopChatRead();
      if (fetchChatsTimerRef.current) {
        clearTimeout(fetchChatsTimerRef.current);
        fetchChatsTimerRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [currentLocation, fetchChats, debouncedFetchChats, resumeNonce, user?.id]);

  // Handle URL chat parameter
  useEffect(() => {
    const urlChatId = searchParams.get('chat');
    // ?tab=hiring&applicationId= deep links are handled by Messages.tsx → DmPanel.

    
    if (!urlChatId || urlChatIdProcessed.current || loading || chats.length === 0) return;

    const targetChat = chats.find(c => c.id === urlChatId);
    
    if (targetChat) {
      if (targetChat.is_announcement && viewMode !== 'announcements') {
        setViewMode('announcements');
        applyViewFilter(chats, 'announcements');
      } else if (!targetChat.is_announcement && viewMode !== 'all') {
        setViewMode('all');
        applyViewFilter(chats, 'all');
      }
      
      setSelectedChatId(urlChatId);
      setShowChatList(false);
      urlChatIdProcessed.current = true;
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, chats, loading, viewMode, setSearchParams, applyViewFilter]);

  return {
    user,
    currentUserId,
    stores,
    currentLocation,
    isMobile,
    isAdmin,
    isManager,
    isSuperAdmin,
    showHiringTab,
    chats,
    selectedChatId,
    setSelectedChatId,
    isNewChatOpen,
    setIsNewChatOpen,
    isAnnouncementOpen,
    setIsAnnouncementOpen,
    loading,
    roleLoading,
    showChatList,
    setShowChatList,
    searchQuery,
    filteredChats,
    viewMode,
    isNewActionOpen,
    setIsNewActionOpen,
    selectedHiringConversation,
    setSelectedHiringConversation,
    pendingHiringApplicationId,
    setPendingHiringApplicationId,
    unreadCounts,
    fetchChats,
    handleSearch,
    handleViewModeChange,
    handleTogglePin,
  };
}
