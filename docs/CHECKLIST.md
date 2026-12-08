# SplitMate – Development Checklist

Legend: `[x]` implemented **and** tested · `[~]` in progress · `[ ]` not started

## Phase 1 – Architecture

- [x] Inspect existing project (empty)
- [x] Architecture, schema, RLS strategy, folder structure, roadmap → `docs/ARCHITECTURE.md`
- [x] Sign-off on open decisions (D1–D8 in ARCHITECTURE)

## Phase 2 – Foundation

- [x] Next.js 16 (App Router, Turbopack) + TypeScript 6 strict (`noUncheckedIndexedAccess`) + ESLint + Prettier
- [x] Tailwind v4 + shadcn/ui (new-york) + theme tokens + dark mode (next-themes)
- [x] Vitest configured
- [x] Supabase clients (browser / server / proxy), `server-only` guards, zod-validated env
- [x] `proxy.ts` session refresh + protected routes + open-redirect-safe `next` param (smoke-tested: 307 → `/login?next=…`)
- [x] Security headers (CSP, XFO, HSTS, nosniff, referrer, permissions) – verified on responses
- [~] Auth: register, verify email, login, logout, forgot / reset password – implemented; Supabase connectivity verified (`invalid_credentials` round-trip); **full email-link flow needs manual test**
- [~] Google OAuth – implemented, hidden until `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` (provider currently disabled in Supabase)
- [x] App shell: sidebar, top bar, mobile sheet nav, bottom nav, theme toggle, user menu, page header, skeletons, empty/error/404 states
- [x] Landing page
- [x] `.env.example`, `.gitignore`, local git repo

## Phase 3 – Database & security

- [x] Migrations 0001–0008 in `supabase/migrations` (extensions, enums, currencies + payment-method seeds)
- [x] Profiles + `auth.users` triggers (create, email sync, backfill of existing users)
- [x] Workspaces (DB-generated join code), settings, members (single-owner index), invitations, join attempts
- [x] Participants + guest contacts (member → participant trigger, name sync)
- [x] Categories (15 defaults per workspace), payment methods, expenses, splits (+ deferred sum check), receipts
- [x] Settlements
- [x] Budgets, budget categories (same-workspace FK), budget alerts
- [x] Notifications + preferences + `private.notify` fan-out
- [x] Audit log triggers (changed-columns diff)
- [x] `private` helper functions; RLS on all 21 tables; column-level write allow-list; `anon` has no access
- [x] Storage buckets + policies; realtime publication for notifications
- [x] PGlite test harness (Supabase shim) + 50 RLS/constraint tests (owner/admin/member/outsider/removed/anon)
- [x] Generated `src/types/database.ts` (`npm run db:types`, staleness test) wired into Supabase clients
- [ ] **Apply migrations to the Supabase project** (manual, D7)

## Phase 4 – Workspace management

- [x] Create / list / switch workspaces (Workspaces page, dashboard list, top-bar switcher)
- [x] Join code generation, preview + confirmation, join, rate limiting (shareable `/join/CODE` links)
- [x] Regenerate code, disable joining, approval requests (approve/decline, requester can cancel)
- [x] In-app email invitations (invite, revoke, accept/decline)
- [x] Roles: change role (owner), remove member, leave, transfer ownership, archive/restore
- [x] Guest participants: create, duplicate detection, contacts privacy, edit/archive, merge into member
- [x] Workspace settings + permissions (owner), categories, payment methods (CRUD, archive)
- [x] Migration 0009 + 79 DB tests; permission parity test (UI mirror vs DB); unit tests for validation/errors
- [ ] **Apply migration 0009 to the Supabase project** (manual, D7)
- [x] Workspace icon image upload (PNG/JPEG/WebP, resized client-side, `workspace-icons` bucket; emoji fallback)

## Phase 5 – Expense engine

- [x] Money parsing/formatting (bigint minor units, no floats), split engine (5 methods) + unit tests
- [x] Expense form with live split preview, running totals, on-behalf payer, guests added inline
- [x] Create / edit (optimistic concurrency) / duplicate / soft delete / restore (RPCs)
- [x] Receipts upload (image compression, PDF, max 10) + signed viewing + removal
- [x] Listing: server pagination, filters (category, person, method, dates, amounts, deleted), sort, search
- [x] Details page + history (audit trail grouped per change)
- [x] Notifications: on-behalf payer, participants on create / update / delete / restore
- [x] Migration 0010 + 23 DB tests (incl. TS↔SQL split parity over 250 random cases); unit tests for validation, form defaults, history
- [ ] **Apply migration 0010 to the Supabase project** (manual, D7)
- [x] Fix: duplicate React key in the "Paid by" list after adding a guest (server re-render + local list); Selects stay controlled
- [x] Faster saves: create / update / delete redirect from the action (target page arrives in the same response, no second `router.push` render); receipts upload in parallel and attach in one action call; edit page and detail page load in one parallel batch (no waterfall)
- [ ] Re-test create / edit / delete / guest add / receipts against the live project after deploying

## UI design system pass

- [x] Design tokens: indigo/ink palette (light + dark), elevation shadows, type scale (`text-display`, `text-title`, `eyebrow`), `money`/`tabular` figures, success/warning/chart colours
- [x] Navigation: sectioned sidebar with workspace shortcuts, context-aware mobile bottom nav, blurred topbar (the interim "Soon" items were replaced by the real pages in Phase 9)
- [x] Dashboard: per-currency monthly stats with month-on-month change, workspace rows with 6-month sparkbars, recent activity timeline
- [x] Workspace overview: stat cards, 6-month trend chart, category breakdown (stacked bar + meters), people, permissions
- [x] Expenses: elevated table / mobile list, hero detail card with split meters, expense form with segmented split picker, allocation meter and sticky action bar
- [x] Shared primitives: StatCard, ChangeChip, ColumnChart, StackedBar, Sparkbars, ProgressMeter (budget-ready `status` tone), layered EmptyState, PageHeader (h1/h2)
- [x] Auth split layout, marketing polish, loading skeletons, consistent section headings on members / participants / categories
- [x] Unit tests for insight maths (`tests/unit/insights.test.ts`); tsc, lint, 243 tests and `next build` green
- [x] Visual check at 390 / 768 / 1440 px in light and dark (public pages + signed-in dashboard, workspaces, overview, expenses, new expense, members, participants, categories, settings)
- [ ] Visual check of the expense table / detail page with real data (test workspace had no expenses)

## Phase 6 – Settlements

- [x] Balance RPCs (net + pairwise; one display currency per workspace, D1) – `workspace_balances`, `pairwise_balances`, `my_workspace_balances` (migration 0011)
- [x] Settlement suggestions (greedy, deterministic, integer, ≤ n − 1 payments) + unit tests (200 random cases) + TS↔SQL balance parity in DB tests
- [x] Record full / partial settlement (prefilled from suggestions, "settle in full", over-payment needs confirmation), edit (optimistic concurrency), void / restore, paginated history + voided list, audit trail, notifications
- [x] Settle-up page (`/w/[id]/settlements`), workspace tab, balance card on the workspace overview
- [x] 18 DB tests (balances, permissions, validation, archived workspace, direct-write denial) + validation unit tests
- [ ] **Apply migration 0011 to the Supabase project** (manual, D7)
- [x] Record several payments at once (several payers → one receiver or one payer → several receivers, same amount each): `record_settlements` RPC (migration 0015, atomic, ≤ 50, one grouped notification), person chips in the settle-up dialog; DB + validation unit tests
- [ ] **Apply migration 0015 to the Supabase project** (manual, D7)
- [x] Income entries (`expenses.kind`, migration 0016): "Add income" / Expense–Income toggle, receiver + members shared with (any split method), category optional; receiver owes each share in balances; excluded from budgets, reports and spending stats; type filter and income total on the list; DB + unit tests
- [ ] **Apply migration 0016 to the Supabase project** (manual, D7)

## Phase 7 – Budgets

- [x] Budget CRUD (workspace / personal, weekly / monthly / yearly / custom, one-off or recurring, category filter) – definer RPCs `create_budget` / `update_budget` (optimistic concurrency) / `archive_budget` / `restore_budget` / `delete_budget` (migration 0012), dialogs, `/budgets`, `/w/[id]/budgets`, detail pages, workspace tab
- [x] Progress calculation + attribution rule tests (workspace = full amounts, personal = own share across or within a workspace; calendar-aligned windows, TS↔SQL window parity on 150 random cases)
- [x] Threshold alerts + notifications (deferred expense trigger, each level once per window, only the highest new level notified, honours `notify` and in-app preferences)
- [x] Budget vs actual analytics (`budget_history`, `budget_breakdown`, pace / projection / daily allowance, period history and category breakdown linking to filtered expenses)
- [ ] **Apply migration 0012 to the Supabase project** (manual, D7)

## Phase 8 – Dashboard & reporting

- [x] Dashboard summary cards + charts + date filters (range presets, spent / your share / expenses vs the previous equally long period, gap-filled trend chart in the most-used currency, per-workspace sparkbars; `summariseRange` unit tests)
- [x] 10 report types with filters (`report_data` / `report_transactions` / `report_settlements` RPCs, migration 0013; range, grouping, category, person, method and currency filters; `/reports/[type]?workspace=` (all workspaces or one; old `/reports` and `/w/[id]/reports` redirect), gated by `view_reports`)
- [x] PDF export (branding, summary, tables, charts, page numbers) – `@react-pdf/renderer`, embedded Geist (OFL), repeated table headers on pre-split pages, ≤ 2 000 rows
- [x] Excel export (multi-sheet, formats, filters, freeze panes, totals/formulas) – `exceljs`, summary + one sheet per table, `SUBTOTAL(109, …)` totals, ≤ 10 000 rows
- [x] Export tests (`tests/exports`: formats, totals, sheet names, 10k-row workbook, 1 000-row paginated PDF, empty reports) + DB tests for the report RPCs
- [ ] **Apply migration 0013 to the Supabase project** (manual, D7)

## Phase 9 – Final features

- [x] Notifications centre (`/notifications`: paged, all/unread, mark read/unread, mark all read, delete, clear read) + top-bar bell with latest items and unread badge (also in the sidebar)
- [x] Realtime: `NotificationsProvider` subscribes to inserts for the signed-in user (RLS-checked JWT), toasts with a safe in-app link, re-counts when the tab becomes visible
- [x] Notification preferences (`/settings/notifications`, per type; `private.notify` honours them) + unit and DB tests
- [ ] **Live test of realtime delivery between two browsers** (manual, needs the deployed project)
- [x] Profile settings (`/settings/profile`): name, avatar upload/remove, preferred currency, time zone picker (+ "use this device"), date format with preview, light/dark appearance saved to the profile, change password, sign out; validation unit tests
- [x] Global search: migration 0014 `search_all` (expenses, settlements, budgets, workspaces, people, categories; RLS-equivalent visibility, wildcard-safe) + trigram index, `Ctrl/⌘ K` / `/` palette with keyboard navigation and page shortcuts; 7 DB tests + unit tests
- [ ] **Apply migration 0014 to the Supabase project** (manual, D7)
- [x] PWA: manifest, generated icons (192/512/maskable/apple/SVG), service worker (offline page + static assets only, no data caching), offline page, install prompt (Android + iOS hint, 30-day snooze); served publicly with `no-store` on `sw.js` – verified on a production build and in E2E
- [ ] PWA install on a real Android / iOS device (manual)
- [x] Logo redesign (split-coin mark on a gradient tile, two-tone wordmark) used in the app, favicon, app icons and preview image
- [x] Link preview: 1200×630 Open Graph image, Twitter card, absolute URLs via `NEXT_PUBLIC_SITE_URL`; shared `/join/CODE` links preview as "Join a workspace on SplitMate" – verified on a production build and in E2E
- [ ] **Check the link preview on the deployed URL** (WhatsApp / Slack / opengraph.xyz) (manual)
- [~] Responsive polish: top bar collapses to icons on phones (search, bell, account menu with the theme switch), install prompt sits above the bottom nav – implemented; no horizontal overflow at 390 px verified on public pages (E2E), signed-in overflow spec needs `E2E_EMAIL` / `E2E_PASSWORD`
- [ ] Visual check of the signed-in pages with real data at 390 / 1440 px (manual)

## Phase 10 – QA & deployment

- [x] Full unit / DB / export run (`npm run check`: typegen, tsc, ESLint, 26 Vitest files) and `next build` green
- [x] E2E: Playwright on Edge, desktop + 390 px – public pages, auth validation, protected redirects, link previews, PWA assets, headers (18 passing)
- [ ] **Signed-in E2E specs** – written (dashboard, search, bell, profile); run with `E2E_EMAIL` / `E2E_PASSWORD` against the live project (manual)
- [x] Security review: RLS on all tables, no anon grants, write allow-list, definer functions with fixed `search_path` (DB tests); CSP/XFO/HSTS/nosniff/referrer/permissions, no `X-Powered-By`, `sw.js` no-store, proxy matcher (unit + E2E); no service-role key or `dangerouslySetInnerHTML` in the app; safe redirects
- [x] Performance review: every FK indexed (test), `EXPLAIN` asserts index use on expense list, title/participant search, notification feed/unread count, splits per participant
- [x] README: env vars, Supabase setup (migrations, URLs, email templates, SMTP, Google), scripts/tests, Vercel deployment, production checklist, dev-mode speed note
- [x] ARCHITECTURE notes for Phases 9–10
- [ ] **Deploy to Vercel and run the production checklist in README §5** (manual)
