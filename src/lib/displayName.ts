export interface DisplayNameParts {
  nickname?: string | null;
  fullName?: string | null;
  metadataFullName?: unknown;
  email?: string | null;
}

const clean = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');

/** Full name for menus: nickname (+ rest of full name), full_name, sign-up name, email, then 'User'. */
export const resolveDisplayName = (p: DisplayNameParts): string => {
  const nickname = clean(p.nickname);
  const fullName = clean(p.fullName);
  if (nickname) return [nickname, ...fullName.split(/\s+/).slice(1)].filter(Boolean).join(' ');
  return fullName || clean(p.metadataFullName) || clean(p.email) || 'User';
};

/** Short name for the header: first word of the same fallback (email shown whole). */
export const resolveFirstName = (p: DisplayNameParts): string => {
  const nickname = clean(p.nickname);
  if (nickname) return nickname;
  const name = clean(p.fullName) || clean(p.metadataFullName);
  if (name) return name.split(/\s+/)[0];
  return clean(p.email) || 'User';
};
