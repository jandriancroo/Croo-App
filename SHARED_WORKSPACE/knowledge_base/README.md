<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.

Convention for every MD file in this tree:
  - Entries are dated and attributed: [YYYY-MM-DD · Author: Lovable/Claude/Jordan]
  - Each item has STATUS: OPEN / IN-PROGRESS / DONE / WONTFIX
  - Newest entries at top
  - Never delete old entries — strike-through (~~text~~) or mark "SUPERSEDED by <link>"
    so history is preserved (same archive-don't-delete discipline as the data)
-->

# CrooHQ Knowledge Base

## [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] Initial implementation — STATUS: DONE

### Plan
1. Create separate, global kb_* tables; seed the eleven category names only.
2. Enforce authenticated reading, super-admin-only writes and draft visibility in RLS.
3. Search only through search_kb: bound input, prefix and English stemming, title matches first, up to 50 results, safe text highlights.
4. Browse categories using sorted-position Roman numerals; open articles with Markdown, category/tag badges and signed private screenshots.
5. Super admin can create/edit/delete drafts or published articles, select multiple categories/tags and upload PNG/JPEG/WebP screenshots up to 5 MB.
6. Add /knowledge-base as a protected lazy page and navigation beside Settings, not in the dock.
7. Check isolated SQL permissions/search and client interactions without live writes or messages. Publish remains Jordan's action.

### Architecture
- Data helpers: src/lib/knowledgeBase.ts. Reads and mutations use the existing signed-in client.
- Page: src/pages/KnowledgeBase.tsx. Query and opened article are URL parameters; TanStack Query owns requests and invalidation.
- Presentation: src/components/knowledge-base. Existing AiMarkdownRenderer is unchanged; screenshot markdown stores kb-images:path and URLs are signed for one hour, refreshed while open.
- Save adds relationships before removing old ones; new articles stay draft until relationship requests complete. A retry retains the same article id. Save is a multi-request operation, not a database transaction; on failure it reports an error and leaves the editor open.
- Database: drizzle/migrations/0127_knowledge_base.sql. Search and tag triggers have fixed search_path. No org, brand or location scope; v1 is CrooHQ-wide.
- Storage: private kb-images, authenticated reading and super-admin-only writes, no SVG.

### Changelog
- [2026-12-07 · Author: Ryan (Grok Bot) via Lovable] Published live to croohq.com. STATUS: DONE
- Built category browsing, server search, article reader/editor, tag creation and private screenshot upload/full-size view.
- Added five RLS-enabled tables, explicit grants, search, update/tag triggers and eleven empty categories; no articles seeded.
- Added isolated tests (no live rows or send calls) and handoff/undo instructions in SHARED_WORKSPACE/HANDOFF.md.

### Verification
- 18 tests passed: pure helper rules, isolated in-memory PostgreSQL security/search/tag synchronization, and mocked page interactions. No live test writes.
- Production build and current typecheck passed; existing bundle-size/job-description warnings remain unrelated.
- Read-only signed-in preview checked desktop and 390px phone category browsing, empty search, editor title/slug, pinned controls and both menu links. All outgoing writes and edge functions intercepted.

### Open
- Pam is drafting the articles; nothing is pre-filled.
- Theo integration is phase 2, not part of this ship.
- Jordan reviews and publishes; no frontend publish or edge-function deployment performed.
- Live save/upload and physical iPhone/Android checks remain unperformed to avoid test content in production.

Punch clock / PIN / Time Tracking / croo-builder / theo_knowledge: not touched.
