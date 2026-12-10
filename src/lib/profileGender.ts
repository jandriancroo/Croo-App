/**
 * Optional profile gender (Jordan, 2026-12-09). Stored in profiles.gender, which client roles
 * cannot read or write directly (migration 0139). Read and write go through the role-checked
 * RPCs get_profile_gender / set_profile_gender: the person themself, or a manager-or-higher who
 * shares one of the person's stores, or a super admin.
 *
 * Never add 'gender' to PROFILE_SAFE_COLUMNS (src/lib/profileColumns.ts).
 */
export type ProfileGender = 'male' | 'female' | 'prefer_not_to_say';

export const PROFILE_GENDER_OPTIONS: { value: ProfileGender; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

/** Select value used for "no gender set" (Radix Select items cannot use an empty string). */
export const GENDER_UNSET = 'unset';

export const normalizeProfileGender = (value: unknown): ProfileGender | null =>
  value === 'male' || value === 'female' || value === 'prefer_not_to_say' ? value : null;
