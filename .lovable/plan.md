# Deploy four edge functions (deploy only)

## Current state (checked read-only)
- main is at e28c19013 (the one-role-per-user merge); working tree clean.
- All four functions exist; shared files _shared/appRoles.ts and _shared/userRoleWrite.ts are present.
- Existing access settings, left as is:
  - user-service: verify_jwt = false
  - utility-service: verify_jwt = false
  - send-push-notification: verify_jwt = true
  - schedule-service: verify_jwt = true

## The only action after approval
Deploy exactly these four functions from the repo, unchanged, in one deploy call:
user-service, utility-service, send-push-notification, schedule-service.

## Not done
- No file edits, commits or config changes.
- No database change or migration.
- No frontend publish, no test calls.

## Report
Success or exact error for each function. Note: the deploy tool returns success plus a source hash, not a version number or timestamp; I'll report what it returns and say plainly if a version/updated time isn't available.
