import { useState, useEffect } from 'react';
import { highestRoleByUser } from '../../../supabase/functions/_shared/appRoles';
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useUserRole, ASSIGNABLE_ROLE_OPTIONS } from '@/hooks/useUserRole';
import { chatStoresFor, type ChatStore } from '@/lib/chatScope';
import { Badge } from '@/components/ui/badge';
import { Users, ChevronDown, ChevronUp } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

interface Profile {
  id: string;
  full_name: string;
  profile_photo_url: string | null;
  role?: string;
}

interface NewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChatCreated: (chatId: string) => void;
  canCreateGroup: boolean;
  locationId?: string;
  locationName?: string;
  /** The viewer's stores in this organization; people from all of them can be picked. */
  stores?: ChatStore[];
}

const ROLE_OPTIONS = ASSIGNABLE_ROLE_OPTIONS;

export function NewChatDialog({ open, onOpenChange, onChatCreated, canCreateGroup, locationId, locationName, stores = [] }: NewChatDialogProps) {
  const { isSuperAdmin, isOrgAdmin, isAdmin } = useUserRole();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [userStores, setUserStores] = useState<Record<string, string[]>>({});
  const [storeFilter, setStoreFilter] = useState('all');
  const multiStore = stores.length > 1;
  const storeKey = stores.map((s) => s.id).join(',');
  const [chatTitle, setChatTitle] = useState('');
  const [isGroup, setIsGroup] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showIndividualSelection, setShowIndividualSelection] = useState(false);

  useEffect(() => {
    if (open) {
      fetchProfiles();
      setSelectedUsers([]);
      setStoreFilter('all');
      setShowIndividualSelection(false);
    }
  }, [open, isSuperAdmin, isOrgAdmin, locationId, storeKey]);

  const fetchProfiles = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // For location-scoped chat, only get users at that location
      if (locationId) {
        const { data: locationUsers } = await supabase
          .from('user_locations')
          .select('user_id, location_id')
          .in('location_id', multiStore ? stores.map((s) => s.id) : [locationId]);

        const byUser: Record<string, string[]> = {};
        (locationUsers || []).forEach(u => (byUser[u.user_id] ??= []).push(u.location_id));
        setUserStores(byUser);
        const userIds = Object.keys(byUser);
        
        if (userIds.length === 0) {
          setProfiles([]);
          return;
        }

        const { data: profileData, error } = await supabase
          .from('profiles')
          .select('id, full_name, profile_photo_url')
          .eq('is_active', true)
          .eq('appears_on_schedule', true)
          .neq('id', user.id)
          .in('id', userIds)
          .order('full_name');

        if (error) throw error;

        // Get roles for these users
        const { data: roles } = await supabase
          .from('user_roles')
          .select('user_id, role');

        const roleByUser = highestRoleByUser(roles);
        const profilesWithRoles = (profileData || []).map(p => ({
          ...p,
          role: (roleByUser.get(p.id) as NonNullable<typeof roles>[number]['role'] | undefined) || 'team_member'
        }));

        setProfiles(profilesWithRoles);
        return;
      }

      // Fallback for super admins without location context
      if (isSuperAdmin) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, profile_photo_url')
          .eq('is_active', true)
          .eq('appears_on_schedule', true)
          .neq('id', user.id)
          .order('full_name');

        if (error) throw error;
        
        const { data: roles } = await supabase
          .from('user_roles')
          .select('user_id, role');

        const roleByUser = highestRoleByUser(roles);
        const profilesWithRoles = (data || []).map(p => ({
          ...p,
          role: (roleByUser.get(p.id) as NonNullable<typeof roles>[number]['role'] | undefined) || 'team_member'
        }));

        setProfiles(profilesWithRoles);
        return;
      }

      setProfiles([]);
    } catch (error: any) {
      console.error('Error fetching profiles:', error);
      toast.error('Failed to load users');
    }
  };

  const shown = storeFilter === 'all' ? profiles : profiles.filter(p => userStores[p.id]?.includes(storeFilter));
  const roleIds = (role: string) => shown.filter(p => (p.role || 'team_member') === role).map(p => p.id);

  const handleSelectAllShown = () => {
    setSelectedUsers(prev => Array.from(new Set([...prev, ...shown.map(p => p.id)])));
  };

  // A role chip picks (or clears) everyone with that role in the list as filtered right now.
  const toggleRole = (role: string) => {
    const ids = roleIds(role);
    setSelectedUsers(prev => ids.every(id => prev.includes(id))
      ? prev.filter(id => !ids.includes(id))
      : Array.from(new Set([...prev, ...ids])));
  };

  const storeTags = (userId: string) => multiStore && (
    <span className="block truncate text-[11px] text-muted-foreground">
      {stores.filter(s => userStores[userId]?.includes(s.id)).map(s => s.name).join(', ')}
    </span>
  );

  const handleCreate = async () => {
    const recipients = selectedUsers;
    
    if (recipients.length === 0) {
      toast.error('Please select at least one user');
      return;
    }

    if (isGroup && !chatTitle.trim()) {
      toast.error('Please enter a chat title');
      return;
    }

    setCreating(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const chatStoreIds = locationId && multiStore
        ? chatStoresFor(recipients.map(id => userStores[id] ?? []), stores.map(s => s.id), locationId, isGroup)
        : locationId ? [locationId] : [];

      // Create chat
      const { data: chat, error: chatError } = await supabase
        .from('chats')
        .insert({
          title: isGroup ? chatTitle.trim() : null,
          is_group: isGroup,
          created_by: user.id,
          location_id: (locationId && chatStoreIds.includes(locationId) ? locationId : chatStoreIds[0]) || null,
          ...(chatStoreIds.length > 1 ? { location_ids: chatStoreIds } : {}),
        })
        .select()
        .single();

      if (chatError) throw chatError;

      // Add members (including creator)
      const members = [...recipients, user.id].map(userId => ({
        chat_id: chat.id,
        user_id: userId,
      }));

      const { error: membersError } = await supabase
        .from('chat_members')
        .insert(members);

      if (membersError) throw membersError;

      toast.success('Chat created');
      onChatCreated(chat.id);
      
      // Reset form
      setSelectedUsers([]);
      setChatTitle('');
      setIsGroup(false);
    } catch (error: any) {
      console.error('Error creating chat:', error);
      toast.error('Failed to create chat');
    } finally {
      setCreating(false);
    }
  };

  const toggleUser = (userId: string) => {
    setSelectedUsers(prev =>
      prev.includes(userId)
        ? prev.filter(id => id !== userId)
        : [...prev, userId]
    );
  };

  const deselectAll = () => setSelectedUsers([]);

  const selectedCount = selectedUsers.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AppDialogContent className="duo-popup max-w-md">
        <AppDialogHeader>
          <DialogTitle>New Chat</DialogTitle>
        </AppDialogHeader>
        <AppDialogBody>

        <div className="space-y-4">
          {canCreateGroup && (
            <div className="flex items-center space-x-2">
              <Checkbox
                id="group"
                checked={isGroup}
                onCheckedChange={(checked) => setIsGroup(checked as boolean)}
              />
              <Label htmlFor="group">Create group chat</Label>
            </div>
          )}

          {isGroup && (
            <div className="space-y-2">
              <Label htmlFor="title">Group Name</Label>
              <Input
                id="title"
                value={chatTitle}
                onChange={(e) => setChatTitle(e.target.value)}
                placeholder="Enter group name"
              />
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Select Users {isGroup && `(${selectedCount} selected)`}</Label>
              {isGroup && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={deselectAll}
                >
                  Clear
                </Button>
              )}
            </div>

            {multiStore && (
              <div className="flex flex-wrap gap-2">
                {[{ id: 'all', name: 'All' }, ...stores].map(st => (
                  <Badge
                    key={st.id}
                    variant={storeFilter === st.id ? 'default' : 'outline'}
                    className="cursor-pointer"
                    onClick={() => setStoreFilter(st.id)}
                  >
                    {st.name}
                  </Badge>
                ))}
              </div>
            )}

            {/* Group chat: Show role selection and all-at-location option */}
            {isGroup && (isAdmin || isOrgAdmin || isSuperAdmin) && (
              <>
                {/* Quick Select: All at Location */}
                <Button
                  type="button"
                  variant={shown.length > 0 && shown.every(p => selectedUsers.includes(p.id)) ? 'default' : 'outline'}
                  className="w-full justify-start gap-2"
                  onClick={handleSelectAllShown}
                >
                  <Users className="h-4 w-4" />
                  {storeFilter === 'all' && multiStore ? 'Everyone' : `All at ${stores.find(s => s.id === storeFilter)?.name ?? locationName ?? 'Location'}`} ({shown.length})
                </Button>

                {/* Role Selection */}
                <div className="space-y-2">
                  <Label className="text-sm">Or select by role:</Label>
                  <div className="flex flex-wrap gap-2">
                    {ROLE_OPTIONS.map(role => {
                      const ids = roleIds(role.value);
                      const count = ids.length;
                      if (count === 0) return null;
                      return (
                        <Badge
                          key={role.value}
                          variant={ids.every(id => selectedUsers.includes(id)) ? 'default' : 'outline'}
                          className="cursor-pointer"
                          onClick={() => toggleRole(role.value)}
                        >
                          {role.label} ({count})
                        </Badge>
                      );
                    })}
                  </div>
                </div>

                {/* Individual Selection (Collapsible for groups) */}
                <Collapsible open={showIndividualSelection} onOpenChange={setShowIndividualSelection}>
                  <CollapsibleTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full justify-between"
                    >
                      Select individual users
                      {showIndividualSelection ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="border rounded-lg max-h-40 overflow-y-auto mt-2">
                      {shown.map((profile) => (
                        <label
                          key={profile.id}
                          className="flex items-center gap-3 p-2 hover:bg-muted cursor-pointer transition-colors"
                        >
                          <Checkbox
                            checked={selectedUsers.includes(profile.id)}
                            onCheckedChange={() => toggleUser(profile.id)}
                          />
                          <Avatar className="h-6 w-6">
                            <AvatarImage src={profile.profile_photo_url || undefined} />
                            <AvatarFallback className="text-xs">
                              {profile.full_name?.charAt(0) || '?'}
                            </AvatarFallback>
                          </Avatar>
                          <span className="flex-1 min-w-0 text-sm">{profile.full_name}{storeTags(profile.id)}</span>
                          <span className="text-xs text-muted-foreground capitalize">{profile.role?.replace('_', ' ')}</span>
                        </label>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </>
            )}

            {/* DM or non-admin group: Simple list */}
            {(!isGroup || (!isAdmin && !isOrgAdmin && !isSuperAdmin)) && (
              <div className="border rounded-lg max-h-60 overflow-y-auto">
                {shown.map((profile) => (
                  <label
                    key={profile.id}
                    className="flex items-center gap-3 p-3 hover:bg-muted cursor-pointer transition-colors"
                  >
                    <Checkbox
                      checked={selectedUsers.includes(profile.id)}
                      onCheckedChange={() => toggleUser(profile.id)}
                    />
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={profile.profile_photo_url || undefined} />
                      <AvatarFallback>
                        {profile.full_name?.charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="flex-1 min-w-0">{profile.full_name}{storeTags(profile.id)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

        </div>
        </AppDialogBody>
        <AppDialogFooter className="sm:flex-col">
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating ? 'Creating...' : 'Create Chat'}
            </Button>
          </div>
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
