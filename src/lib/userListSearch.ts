export interface SearchableUser {
  full_name?: string | null;
  nickname?: string | null;
  email?: string | null;
}

/** Live client-side filter for the User Management list: name, nickname or email, case-insensitive. Every word must match. */
export function userMatchesSearch(user: SearchableUser, query: string): boolean {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [user.full_name, user.nickname, user.email].filter(Boolean).join(' ').toLowerCase();
  return words.every(word => haystack.includes(word));
}
