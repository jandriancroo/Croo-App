# Undo — Employee profile redesign (2026-12-08, build 26.12.08.2337)
UI-only; no database change, nothing to roll back in the DB.
1. `git revert --no-edit f8a5cdc8e 0f4c224e6` (reverts EmployeeProfileDialog.tsx, its locationAccess test, and the HANDOFF entry text — re-add a HANDOFF line noting the revert). Or in Lovable, restore the version at commit c015085b7 for those two files only.
2. Publish to croohq.com.
3. Check: profile opens as the single long page with the 'Employee Profile' title; 6-digit PIN tools (eye/edit/generate) still present (they shipped earlier in 630767c0a and are not part of this revert).
Do not revert 630767c0a/0135/0136 as part of this.

## Header "mockup E" (2026-12-09, commit 5bc48a2c3)
UI-only. Undo: `git revert --no-edit 5bc48a2c3`, push to main, publish via Lovable deploy. Restores the previous header (role label/pill row, Details toggle). No database change.

## Work tab: wage under Role (2026-12-09, commit cb0b5d40e)
UI-only layout move. Undo: `git revert --no-edit cb0b5d40e`, push to main, publish via Lovable deploy. No database change.
