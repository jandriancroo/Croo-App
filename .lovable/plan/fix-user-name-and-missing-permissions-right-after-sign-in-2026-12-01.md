# Fix: "User" name and missing permissions right after sign-in

One change. No data edits, no publish.

## What changes for people
Right after sign-in, a slow or failed first lookup no longer sticks. The app quietly retries, keeps the last known role while it does, and shows a real name (nickname, full name, sign-up name, or email) instead of "User".

## Files and approach

1. `src/lib/auth.tsx`
   - Export the existing `withTimeout` (no copy).
   - In `onAuthStateChange`: on `SIGNED_IN` or `TOKEN_REFRESHED` with a session, `setTimeout(() => { queryClient.invalidateQueries({ queryKey: ['user-role'] }); queryClient.invalidateQueries({ queryKey: ['user-profile'] }); }, 0)`. No awaited Supabase call inside the callback.

2. `src/hooks/useUserRole.tsx`
   - Wrap `supabase.rpc('get_user_role', …)` in `withTimeout(…, 10_000, 'Role lookup timed out')`.
   - Throw on RPC error; throw when data is null/empty. Remove the `'team_member'` fallback.
   - Add `retry: 3` (default backoff) and `placeholderData: keepPreviousData`. Keep staleTime, gcTime, refetchOnWindowFocus.
   - Export the query function (e.g. `fetchUserRole(userId)`) so tests can call it directly; the hook uses it.

3. `src/components/Layout.tsx`
   - `['user-profile', user?.id]` query: read `error` and throw it so React Query retries (default retries).
   - Add a small exported pure helper `resolveDisplayName({ nickname, fullName, metadataFullName, email })` in a new `src/lib/displayName.ts`, returning the first non-blank of nickname → profile full_name → `user.user_metadata.full_name` → `user.email` → `'User'`.
   - `displayFullName` (line ~786) and the menu label (line ~1353) use it; `firstName` (line ~789) uses the first word of the same result (email used whole). Initials follow the same result.

4. Migration `drizzle/migrations/0119_get_user_role_grants.sql` (applied with the migration tool, meta updated automatically), exactly:
   ```sql
   REVOKE EXECUTE ON FUNCTION public.get_user_role(uuid) FROM PUBLIC, anon;
   GRANT EXECUTE ON FUNCTION public.get_user_role(uuid) TO authenticated, service_role;
   ALTER FUNCTION public.get_user_role(uuid) SET search_path = public, pg_temp;
   ```
   After applying, confirm by query that anon has no EXECUTE and the search_path is set.

## Tests (vitest)
- `src/hooks/useUserRole.test.tsx`: RPC error → rejects; null and empty → rejects; never resolves `'team_member'` as a fallback; hook retries (mocked RPC fails then succeeds → final role is the real one).
- `src/lib/displayName.test.ts`: each step of the fallback order, blanks skipped, ends at `'User'`.
- Timeout: with fake timers, a never-resolving RPC makes `fetchUserRole` reject after 10,000 ms.

## Checks
Full test suite (capped workers) and a production build; report both results, plus the commit. Generated types file may regenerate from the migration tool; no other files touched.
