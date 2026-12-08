# SplitMate – Architecture (Phase 1)

Status: **APPROVED (2026-12-06)** · Target: production-grade collaborative expense & budgeting PWA

### Signed-off decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Currency is a display setting only – no conversion.** Default INR (₹). A workspace's currency (and a user's preferred currency for cross-workspace views) only changes the symbol/format in the UI and reports. All amounts use a fixed 2-decimal scale (stored as integer hundredths). Expenses/settlements/budgets have no own currency column. |
| D2  | One payer per expense.                                                                                                                                                                                                                                                                                                                              |
| D3  | No income tracking in v1.                                                                                                                                                                                                                                                                                                                           |
| D4  | Amounts must be > 0; refunds recorded as reverse settlements.                                                                                                                                                                                                                                                                                       |
| D5  | Workspaces are **archived** (soft), not hard-deleted. Archived = read-only, hidden from default lists, owner can restore.                                                                                                                                                                                                                           |
| D6  | Shares accept decimals (up to 2 decimal places, e.g. 1.5).                                                                                                                                                                                                                                                                                          |
| D7  | Migrations are applied manually through the Supabase SQL editor (ordered files in `supabase/migrations`).                                                                                                                                                                                                                                           |
| D8  | Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.                                                                                                                                                                                                                                                                       |

---

## 0. Current project inspection

| Item                  | Finding                                                                               |
| --------------------- | ------------------------------------------------------------------------------------- |
| `c:\SplitMate`        | Empty – greenfield project                                                            |
| Node / npm            | Node 24.21 (portable), npm 11.19, registry = authenticated Artifactory                |
| git                   | 2.49                                                                                  |
| Docker / Supabase CLI | **Not installed** → no local Supabase stack, no `supabase test db`                    |
| Deno                  | Blocked by policy → Edge Functions cannot be run locally                              |
| Browsers              | Microsoft Edge present → Playwright can use `channel: 'msedge'` (no browser download) |

---

## 1. Application architecture

```mermaid
flowchart LR
  subgraph Client["Browser / Installed PWA"]
    RSC["React Server Components (HTML)"]
    CC["Client Components\n(forms, charts, realtime)"]
    SW["Service Worker\n(static asset cache only)"]
  end
  subgraph Next["Next.js App Router (Vercel, Node runtime)"]
    MW["middleware / proxy\nsession refresh + route guard"]
    SC["Server Components\n→ src/server/queries"]
    SA["Server Actions\nzod validation → RPC"]
    RH["Route Handlers\n/api/reports/export (PDF/XLSX)\n/auth/callback, /auth/confirm"]
    DOM["Domain lib (pure TS)\nmoney · splits · balances · budgets"]
  end
  subgraph SB["Supabase"]
    AUTH["Auth (email+pwd, Google)"]
    PG["Postgres\nRLS · constraints · triggers\nSECURITY DEFINER RPCs (private schema helpers)"]
    ST["Storage\nreceipts (private) · avatars · workspace-icons"]
    RT["Realtime\nnotifications, expenses"]
  end
  CC -- "anon key + user JWT\n(realtime, storage upload)" --> SB
  MW --> AUTH
  SC -- "user-scoped client (RLS)" --> PG
  SA --> DOM
  SA -- "user-scoped client (RLS)" --> PG
  RH -- "user-scoped client (RLS)" --> PG
```

### Key principles

1. **Postgres is the source of truth and the last line of defence.** Every financial and permission rule is enforced in the database (constraints, triggers, RLS, RPCs). Frontend/server-action validation exists for UX only.
2. **Every request runs as the user.** Server code uses `@supabase/ssr` with the user's cookies; the service-role key is **not needed for any core feature** (only optional account deletion). It is never imported into client bundles (`server-only` guard).
3. **Pure, tested domain layer.** Split, rounding, balance, settlement-suggestion and budget math live in `src/lib/domain/*` – no React, no Supabase – and are shared by server actions, report exports and tests.
4. **Integer money.** Amounts are `bigint` minor units in Postgres and integer/`BigInt` in TypeScript. User input is parsed from strings (never `parseFloat`). Display uses `Intl.NumberFormat` on the decimal string.
5. **Reads: Server Components → query modules. Writes: Server Actions → RPCs** (atomic multi-row operations such as expense + splits in one transaction).
6. **Authentication on the server uses `supabase.auth.getUser()` / `getClaims()`** (verified JWT), never the unverified `getSession()`.

### Request flows

| Flow           | Path                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Page load      | middleware refreshes session → RSC calls `server/queries/*` → PostgREST/RPC under RLS → render                                                                           |
| Mutation       | client form (RHF + zod) → Server Action (zod re-validate, compute split via domain lib) → RPC (re-validates, DB constraints) → `revalidatePath` → toast from real result |
| Receipt upload | client compresses image (canvas) → direct upload to `receipts/{workspace_id}/{expense_id}/{uuid}` (Storage RLS) → Server Action inserts `receipts` row                   |
| Export         | `GET /api/reports/export?type=…&format=pdf                                                                                                                               | xlsx&filters…`→ user-scoped queries (paged in 1 000-row batches) →`@react-pdf/renderer` / ExcelJS → streamed file |
| Notifications  | DB triggers/RPCs insert `notifications` → Realtime channel filtered by `user_id` → bell badge + toast                                                                    |

### Where Edge Functions fit

Deno cannot run on this machine, and all privileged work can be done safely by `SECURITY DEFINER` Postgres functions and Next.js server code. Edge Functions are therefore **reserved for optional later work** (e.g. email digests via custom SMTP/Resend). No core feature depends on them.

---

## 2. Database schema

Extensions: `pgcrypto` (secure random), `citext` (case-insensitive email), `pg_trgm` (fuzzy name/search).
Schemas: `public` (exposed via API), `private` (helper functions, **not** exposed).
All tables: `id uuid primary key default gen_random_uuid()`, `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` (maintained by a shared `set_updated_at` trigger) unless noted.

### 2.1 Enums

| Enum                | Values                                                                                                                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace_role`    | `owner`, `admin`, `member`                                                                                                                                                                                                                    |
| `member_status`     | `active`, `left`, `removed`                                                                                                                                                                                                                   |
| `split_method`      | `equal`, `exact`, `percentage`, `shares`, `adjustment` (= "custom")                                                                                                                                                                           |
| `budget_scope`      | `workspace`, `personal`                                                                                                                                                                                                                       |
| `budget_period`     | `weekly`, `monthly`, `yearly`, `custom`                                                                                                                                                                                                       |
| `invitation_kind`   | `email_invite`, `join_request`                                                                                                                                                                                                                |
| `invitation_status` | `pending`, `accepted`, `declined`, `revoked`, `expired`                                                                                                                                                                                       |
| `notification_type` | `member_joined`, `member_left`, `role_changed`, `join_request`, `invitation`, `expense_created`, `expense_on_behalf`, `expense_updated`, `expense_deleted`, `budget_threshold`, `budget_exceeded`, `settlement_recorded`, `workspace_updated` |

### 2.2 Tables

**Reference**

| Table             | Columns                                                                                      | Notes                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `currencies`      | `code char(3) pk`, `name`, `symbol`, `locale`                                                | Display only (D1). Seeded (INR, USD, EUR, GBP, AED, SGD, AUD, CAD, …). Read-only to users.                                   |
| `payment_methods` | `id`, `workspace_id uuid null → workspaces`, `name`, `icon`, `is_system bool`, `archived_at` | System rows (`workspace_id null`): Cash, UPI, Credit Card, Debit Card, Bank Transfer, Other. Workspaces may add custom ones. |

**Identity & workspaces**

| Table                     | Columns                                                                                                                                                                                                                                                                                                   | Constraints / indexes                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`                | `id pk → auth.users on delete cascade`, `full_name`, `email citext`, `avatar_path`, `preferred_currency → currencies default 'INR'`, `time_zone default 'Asia/Kolkata'`, `date_format` (check in `dd/MM/yyyy`,`MM/dd/yyyy`,`yyyy-MM-dd`,`dd MMM yyyy`), `theme` (`light`,`dark`,`system`)                 | Created by trigger on `auth.users` insert; email kept in sync by trigger.                                                                                                    |
| `workspaces`              | `id`, `name` (1–80), `description` (≤500), `icon_path`, `icon_emoji`, `default_currency → currencies default 'INR'`, `owner_id → profiles`, `join_code char(4)`, `join_enabled bool default true`, `join_requires_approval bool default false`, `join_code_rotated_at`, `archived_at`, `archived_by`      | `unique(join_code)`, `check (join_code ~ '^[A-HJ-NP-Z2-9]{4}$')`                                                                                                             |
| `workspace_settings`      | `workspace_id pk → workspaces cascade`, `members_can_add_guests`, `members_can_edit_any_expense`, `members_can_delete_own_expense`, `members_can_record_settlements`, `members_can_manage_budgets`, `members_can_view_reports`, `members_can_manage_categories`, `admins_can_manage_members` (all `bool`) | The "configurable permissions". Read by `private.has_permission()`.                                                                                                          |
| `workspace_members`       | `id`, `workspace_id → workspaces cascade`, `user_id → profiles cascade`, `role workspace_role`, `status member_status`, `joined_at`, `left_at`, `invited_by → profiles`                                                                                                                                   | `unique(workspace_id, user_id)`; partial unique `(workspace_id) where role='owner' and status='active'` (exactly one active owner); index `(user_id, status)`                |
| `workspace_invitations`   | `id`, `workspace_id`, `kind invitation_kind`, `email citext null`, `user_id null → profiles`, `role` (`admin`/`member`), `status`, `invited_by`, `responded_by`, `expires_at`, `responded_at`                                                                                                             | Email invites (shown in-app to the matching registered user) and join requests (when approval is required). Partial unique `(workspace_id, user_id) where status='pending'`. |
| `workspace_join_attempts` | `id bigint identity`, `user_id`, `code_tried char(4)`, `success bool`, `created_at`                                                                                                                                                                                                                       | Rate-limit ledger. Index `(user_id, created_at desc)`. No RLS access for users (definer function only).                                                                      |

**Participants (members + guests)**

| Table                  | Columns                                                                                                                                                                                                                                                     | Constraints / indexes                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `participants`         | `id`, `workspace_id → workspaces cascade`, `user_id null → profiles on delete set null`, `display_name` (1–80), `name_normalized` (generated `lower(trim(display_name))`), `is_guest` (generated `user_id is null`), `created_by → profiles`, `archived_at` | `unique(workspace_id, id)` (target for composite FKs); partial unique `(workspace_id, user_id) where user_id is not null`; GIN trigram on `name_normalized` |
| `participant_contacts` | `participant_id pk → participants cascade`, `workspace_id`, `email citext null`, `phone text null`                                                                                                                                                          | Separate table so guest contact data has **stricter RLS** (admins + creator only). Partial unique `(workspace_id, email) where email is not null`.          |

**Expenses**

| Table                | Columns                                                                                                                                                                                                                                                                                                   | Constraints / indexes                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expense_categories` | `id`, `workspace_id → workspaces cascade`, `name` (1–50), `icon`, `color` (`#RRGGBB`), `is_default`, `sort_order`, `archived_at`                                                                                                                                                                          | `unique(workspace_id, lower(name))`, `unique(workspace_id, id)`. Defaults copied per workspace at creation so each workspace can edit them.                                                                                                                                                                                                                                                                                   |
| `expenses`           | `id`, `workspace_id`, `title` (1–120), `description`, `notes`, `amount_minor bigint`, `category_id`, `payment_method_id → payment_methods`, `expense_date date`, `paid_by_participant_id`, `created_by → profiles`, `updated_by`, `split_method`, `deleted_at`, `deleted_by`, `search tsvector generated` | `check (amount_minor > 0)`; **composite FKs** `(workspace_id, category_id) → expense_categories(workspace_id, id) on delete restrict` and `(workspace_id, paid_by_participant_id) → participants(workspace_id, id) on delete restrict` (cross-workspace references impossible); indexes `(workspace_id, expense_date desc) where deleted_at is null`, `(workspace_id, category_id)`, `(paid_by_participant_id)`, GIN `search` |
| `expense_splits`     | `id`, `expense_id → expenses cascade`, `workspace_id`, `participant_id`, `share_minor bigint`, `input_exact_minor bigint null`, `input_percent_bp int null` (basis points, 10000 = 100 %), `input_shares numeric(12,2) null`, `input_adjustment_minor bigint null`                                        | `unique(expense_id, participant_id)`; `check (share_minor >= 0)`; composite FK `(workspace_id, participant_id) → participants(workspace_id, id) restrict`; **deferred constraint trigger**: `sum(share_minor) = expenses.amount_minor` at commit; index `(participant_id)`, `(workspace_id)`                                                                                                                                  |
| `receipts`           | `id`, `expense_id → expenses cascade`, `workspace_id`, `storage_path unique`, `file_name`, `mime_type` (jpeg/png/webp/pdf), `size_bytes` (≤ 10 MB), `uploaded_by`                                                                                                                                         | Storage object deleted via server action on removal.                                                                                                                                                                                                                                                                                                                                                                          |

**Settlements & budgets**

| Table               | Columns                                                                                                                                                                                                                                                                                                                         | Constraints / indexes                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settlements`       | `id`, `workspace_id`, `from_participant_id` (payer), `to_participant_id` (receiver), `amount_minor bigint`, `settled_on date`, `payment_method_id`, `notes`, `recorded_by → profiles`, `deleted_at`, `deleted_by`                                                                                                               | `check (amount_minor > 0)`, `check (from_participant_id <> to_participant_id)`; composite FKs to participants; index `(workspace_id, settled_on desc) where deleted_at is null`                                |
| `budgets`           | `id`, `scope budget_scope`, `workspace_id null`, `owner_user_id null → profiles`, `name`, `description`, `amount_minor bigint > 0`, `period budget_period`, `start_date`, `end_date null`, `is_recurring bool`, `alert_thresholds smallint[] default '{50,75,90,100}'`, `notify bool default true`, `created_by`, `archived_at` | `check (scope='workspace' → workspace_id not null)`, `check (scope='personal' → owner_user_id not null)`, `check (period='custom' → end_date is not null and end_date >= start_date)`, thresholds within 1–100 |
| `budget_categories` | `budget_id → budgets cascade`, `category_id → expense_categories cascade`                                                                                                                                                                                                                                                       | PK `(budget_id, category_id)`. Empty set = all categories. Only allowed when `budgets.workspace_id` is set (trigger).                                                                                          |
| `budget_alerts`     | `id`, `budget_id`, `period_start date`, `threshold smallint`, `triggered_at`                                                                                                                                                                                                                                                    | `unique(budget_id, period_start, threshold)` → each threshold notifies once per period.                                                                                                                        |

**Notifications & audit**

| Table                      | Columns                                                                                                                                                                                       | Notes                                                                                                                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notifications`            | `id`, `user_id → profiles cascade`, `workspace_id null`, `type notification_type`, `title`, `body`, `link`, `data jsonb`, `read_at`                                                           | Index `(user_id, read_at, created_at desc)`. Inserted only by definer functions/triggers.                                                                                                                                                                                              |
| `notification_preferences` | `user_id`, `type notification_type`, `in_app bool default true`                                                                                                                               | PK `(user_id, type)`. Missing row = enabled.                                                                                                                                                                                                                                           |
| `audit_logs`               | `id bigint identity`, `workspace_id`, `actor_id`, `entity_type`, `entity_id`, `action` (`insert`/`update`/`delete`/`soft_delete`/`restore`), `old_data jsonb`, `new_data jsonb`, `created_at` | Written by a generic `SECURITY DEFINER` trigger on `workspaces`, `workspace_members`, `participants`, `expenses`, `expense_splits`, `settlements`, `budgets`. **No insert/update/delete grants** for `authenticated`. Index `(workspace_id, entity_type, entity_id, created_at desc)`. |

### 2.3 Relationships (ER)

```mermaid
erDiagram
  profiles ||--o{ workspace_members : "is"
  workspaces ||--o{ workspace_members : has
  workspaces ||--|| workspace_settings : has
  workspaces ||--o{ workspace_invitations : has
  workspaces ||--o{ participants : has
  profiles |o--o{ participants : "linked as"
  participants ||--o| participant_contacts : has
  workspaces ||--o{ expense_categories : has
  workspaces ||--o{ expenses : has
  expense_categories ||--o{ expenses : classifies
  payment_methods |o--o{ expenses : "paid via"
  participants ||--o{ expenses : "paid_by"
  profiles ||--o{ expenses : "created_by"
  expenses ||--|{ expense_splits : "split into"
  participants ||--o{ expense_splits : owes
  expenses ||--o{ receipts : has
  workspaces ||--o{ settlements : has
  participants ||--o{ settlements : "from / to"
  workspaces |o--o{ budgets : "workspace budgets"
  profiles |o--o{ budgets : "personal budgets"
  budgets ||--o{ budget_categories : limits
  expense_categories ||--o{ budget_categories : in
  budgets ||--o{ budget_alerts : fires
  profiles ||--o{ notifications : receives
  workspaces ||--o{ audit_logs : records
```

### 2.4 RPC / function inventory

| Function                                                                                                                                                           | Security                              | Purpose                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `private.is_member(ws)`, `private.member_role(ws)`, `private.has_permission(ws, perm)`, `private.my_participant_id(ws)`                                            | definer, `stable`, `search_path = ''` | RLS helpers (bypass RLS internally → no recursion)                                                                                                                                                 |
| `private.generate_join_code()`                                                                                                                                     | definer                               | 4 chars from 32-symbol alphabet via `gen_random_bytes` (no modulo bias), retry on collision                                                                                                        |
| `create_workspace(name, description, currency, icon_emoji)`                                                                                                        | definer                               | Workspace + owner membership + owner participant + settings + default categories + code, atomically                                                                                                |
| `preview_workspace_by_code(code)`                                                                                                                                  | definer                               | Normalises (upper/trim), rate-limited; returns name/icon/member count only (join confirmation screen)                                                                                              |
| `join_workspace(code)`                                                                                                                                             | definer                               | Rate-limited; joins or creates a join request; creates/links participant; notifies admins                                                                                                          |
| `regenerate_join_code(ws)`, `set_join_settings(ws, enabled, requires_approval)`                                                                                    | definer                               | Admin/owner only                                                                                                                                                                                   |
| `respond_join_request(id, accept)`, `invite_by_email(ws, email, role)`, `respond_invitation(id, accept)`                                                           | definer                               |                                                                                                                                                                                                    |
| `set_member_role(ws, user, role)`, `remove_member(ws, user)`, `leave_workspace(ws)`, `transfer_ownership(ws, user)`                                                | definer                               | Role rules enforced inside                                                                                                                                                                         |
| `create_expense(payload jsonb)`, `update_expense(id, payload jsonb)`, `soft_delete_expense(id)`, `restore_expense(id)`                                             | invoker (RLS applies)                 | Expense + splits in one transaction; verifies participants, sum, permissions                                                                                                                       |
| `record_settlement(ws, payload)`, `update_settlement(id, payload, expected_updated_at)`, `void_settlement(id)`, `restore_settlement(id)`                           | definer (0011)                        | `record_settlements` permission; edit/void/restore by the recorder or admins; notifies both parties                                                                                                |
| `record_settlements(ws, payloads)`                                                                                                                                 | definer (0015)                        | 1–50 settlements in one transaction; one payer or one receiver; one grouped notification                                                                                                           |
| `link_guest_to_member(guest_id, member_participant_id)`                                                                                                            | definer, admin                        | Merges a guest into a registered member (re-points splits/settlements/payer, keeps audit)                                                                                                          |
| `workspace_balances(ws)` / `pairwise_balances(ws)` / `my_workspace_balances()`                                                                                     | definer (0011, 0016), members only    | Per participant aggregates (one display currency per workspace, D1); the caller's net per workspace. Income (`kind = 'income'`, 0016) reverses direction: the receiver owes each split participant |
| `create_budget(payload)`, `update_budget(id, payload, expected_updated_at)`, `archive_budget` / `restore_budget` / `delete_budget(id)`                             | definer (0012)                        | `manage_budgets` for workspace budgets; personal budgets owner-only; categories synced in the same tx                                                                                              |
| `list_budgets(ws?, as_of, include_archived, budget_id?)`, `budget_history(id, as_of, periods)`, `budget_breakdown(id, from, to)`                                   | definer (0012), visibility-checked    | Planned / actual / tx count for the window containing `as_of`; past windows; spending per category                                                                                                 |
| `dashboard_summary(...)`, `spending_trend(...)`, `spending_by_category(...)`, `spending_by_person(...)`, `spending_by_workspace(...)`, `payment_distribution(...)` | invoker                               | Single-query aggregates for dashboard and reports                                                                                                                                                  |
| `search_all(q, limit)`                                                                                                                                             | invoker                               | Global search (tsvector + trigram) across expenses, participants, workspaces, categories, settlements                                                                                              |

---

## 3. Workspace / member / guest participant model

```
auth.users ─1:1─ profiles ─┬─< workspace_members >── workspaces     (ACCESS: who can log in & see data)
                           │
                           └─< participants (user_id) >── workspaces (MONEY: who pays / owes)
                                participants (user_id = null) = guest
```

- **Two separate concepts:**
  - `workspace_members` = **access control** (registered users only; role + status).
  - `participants` = **financial identity** inside a workspace (registered or guest).
- When a user joins a workspace, a trigger creates (or re-activates) their participant row linked by `user_id`. Guests are participant rows with `user_id = null`.
- **Expenses, splits and settlements reference `participants` only** – never `workspace_members`. Therefore balances, reports and settlements treat members and guests identically, and nothing assumes a participant has an account.
- `created_by` (a `profiles` id – the logged-in actor) and `paid_by_participant_id` (any participant) are distinct columns. "Rahul logs on behalf of Priya" ⇒ `created_by = Rahul.user_id`, `paid_by = Priya.participant_id`. `created_by` is forced to `auth.uid()` by trigger and cannot be updated (column privilege revoked + trigger).
- **Leaving / removal:** `workspace_members.status → left|removed` (row kept, RLS access revoked immediately). The participant row stays (shown with a "former member" badge), so history, balances and reports remain correct.
- **Guests:** created and reused within a workspace (`members_can_add_guests` permission). Duplicate prevention: on create, the server searches trigram-similar names and same email/phone and returns candidates; the user must explicitly pick an existing one or confirm "create new" (two guests named "Amit" are allowed but require explicit confirmation and are disambiguated by contact hint/initials).
- **Guest privacy:** contact info lives in `participant_contacts`, readable only by owner/admins and the guest's creator. Guests have no login and no access to anything.
- **Guest → registered linking:** when a guest later registers and joins, an admin runs `link_guest_to_member` which merges the guest into the member's participant row (all references re-pointed in one transaction, audited). If the member has no participant yet, the guest row is simply linked (`user_id` set).
- **Account deletion:** `participants.user_id` is `on delete set null` and `display_name` is a snapshot, so the person becomes a guest-like participant and history is retained.

---

## 4. Expense split calculation strategy

**Representation**

- Amount → `bigint` hundredths (`₹1,000.00` → `100000`); fixed 2-decimal scale for every display currency (D1).
- Input parsing: string regex `^\d{1,13}(\.\d{0,2})?$` → integer; no `parseFloat`, no `Number * 100`.
- Domain engine uses `BigInt` for intermediate products (e.g. `amount × basis points` can exceed 2^53).
- Percentages in **basis points** (2 decimal places of a percent; `33.33 % = 3333`, total must be `10000`).
- Shares: positive decimals with up to 2 places (D6), scaled ×100 to integers before calculation.

**Algorithms** (largest-remainder / Hamilton method, deterministic tie-break = participant order in the form)

| Method                | Rule                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Equal                 | `base = floor(A / n)`, `r = A − base·n`; first `r` participants get `+1`. `₹1000 / 3 → 333.34, 333.33, 333.33`                            |
| Exact                 | Each share entered; **must sum exactly to A** (error shows the difference).                                                               |
| Percentage            | `raw_i = A · bp_i`; `share_i = floor(raw_i / 10000)`; leftover units go to largest remainders. `Σ bp` must be `10000`.                    |
| Shares                | `share_i = floor(A · w_i / W)`; leftover units by largest remainder.                                                                      |
| Adjustment ("custom") | Each participant has a ± adjustment; `rest = A − Σ adj` split equally (as above) then adjustments added; every final share must be `≥ 0`. |

**Invariants (tested and DB-enforced)**

1. `Σ share_minor = amount_minor` – deferred constraint trigger fails the transaction otherwise.
2. `share_minor ≥ 0`, `amount_minor > 0` (zero/negative expenses rejected – refunds are out of scope for v1, see risks).
3. At least one participant; no duplicate participant per expense; all participants belong to the expense's workspace (composite FK).
4. Excluding someone = not including them in `expense_splits`.
5. The **server recomputes** splits from the raw inputs using the same domain function; client-calculated numbers are only for the live preview ("split breakdown before saving").

---

## 5. Settlement & balance calculation strategy

Computed **per workspace** (one display currency per workspace, D1), excluding soft-deleted expenses/settlements.

For participant _p_:

$$
\text{net}_p = \underbrace{\sum \text{amount}(\text{paid by } p)}_{\text{paid}} - \underbrace{\sum \text{share}_p}_{\text{owed}} + \underbrace{\sum \text{settlements sent by } p}_{\text{sent}} - \underbrace{\sum \text{settlements received by } p}_{\text{received}}
$$

- `net > 0` → receivable (others owe _p_); `net < 0` → payable. Invariant: $\sum_p \text{net}_p = 0$ (tested).
- Settlements live in their own table and are **never** counted as expenses, budgets or spending → no double counting.
- **Views offered:**
  - _Pairwise ledger_: for each expense, every non-payer participant owes the payer their share; netted per pair and reduced by settlements between that pair (what "Priya owes Rahul ₹2,000" shows).
  - _Simplified suggestions_: greedy min-cash-flow on net balances – repeatedly match the largest debtor with the largest creditor, transfer `min(|debt|, credit)`; ≤ _n−1_ transfers, deterministic ordering, integer arithmetic.
- **Partial settlement** = any amount below the outstanding figure; the remainder stays. **Full settlement** pre-fills the outstanding amount. Over-payment is allowed only after an explicit warning (it flips the direction).
- Aggregation is done in SQL (`workspace_balances`) – one query, no N+1; suggestions run in the TS domain layer on the aggregated result.
- Members who left and guests appear whenever their balance is non-zero.

---

## 6. Budget strategy (attribution rule)

| Budget scope                        | What counts                                                                                                                                                                             | Why                                                                                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Workspace** (`scope='workspace'`) | Full `amount_minor` of each non-deleted expense in that workspace, within the period, matching the budget's categories and currency                                                     | Each expense counted exactly once per workspace budget                                                                                           |
| **Personal** (`scope='personal'`)   | The user's **own share** (`expense_splits.share_minor` where the participant is linked to the user), optionally limited to one workspace; categories only when limited to one workspace | Measures what the user _consumed_, not what they fronted for others. Paying a ₹3,000 dinner for three uses ₹1,000 of the payer's personal budget |

- Settlements never count toward any budget.
- Workspace budgets display in the workspace currency; cross-workspace personal budgets display in the user's preferred currency (symbol only, D1).
- Recurring budgets (`weekly/monthly/yearly`): the window is the calendar week (Monday–Sunday), month or year containing `as_of` (the user's today in their time zone), with the first window clipped to `start_date`. One-off budgets run one period from `start_date`; `custom`: fixed `start_date..end_date`. `private.budget_window` (SQL) and `budgetWindow` (TS) are parity-tested.
- `private.budget_items(budget, from, to)` is the single attribution source used by progress, history, breakdown and alerts.
- Status bands: `< 50 %` on track · `≥ 50` · `≥ 75` · `≥ 90` · `= 100` reached · `> 100` exceeded.
- Alerts: a deferred constraint trigger on `expenses` runs `private.evaluate_budget()` for the workspace's budgets and the personal budgets of everyone in the splits. Crossed levels (thresholds + 101 = exceeded) are inserted into `budget_alerts` once per window; only the highest new level is notified (all active members for workspace budgets, the owner for personal ones) honouring `budgets.notify` and in-app preferences. Archived budgets are skipped.

---

## 7. RLS & security strategy

**Mechanics**

- RLS enabled on **every** `public` table. Default deny; explicit policies per command.
- Helper functions in a non-exposed `private` schema, `SECURITY DEFINER`, `STABLE`, `SET search_path = ''`, fully qualified names. Policies call `(select private.is_member(workspace_id))` (wrapped in `select` for per-statement caching). Because helpers bypass RLS, policies on `workspace_members` never recurse.
- `EXECUTE` on definer functions revoked from `public`/`anon`, granted to `authenticated` only where intended.
- Immutable columns (`created_by`, `workspace_id`, `recorded_by`, `user_id` on memberships) protected by `REVOKE UPDATE (col)` and `BEFORE UPDATE` triggers; `created_by`/`recorded_by` forced to `auth.uid()` on insert.
- Workspace-scoped child tables carry `workspace_id` (denormalised) so policies are a single indexed check, not joins.

**Policy matrix** (M = active member, A = admin, O = owner, perm = `workspace_settings` flag)

| Table                    | SELECT                                            | INSERT                                  | UPDATE                                            | DELETE                                  |
| ------------------------ | ------------------------------------------------- | --------------------------------------- | ------------------------------------------------- | --------------------------------------- |
| profiles                 | self + co-members (name/avatar)                   | trigger                                 | self                                              | – (cascade)                             |
| workspaces               | M                                                 | via `create_workspace`                  | A/O (settings fields); archive/restore O via RPC  | – (archive only, D5)                    |
| workspace_settings       | M                                                 | via RPC                                 | O (+A if allowed)                                 | cascade                                 |
| workspace_members        | M                                                 | via RPC                                 | via RPC                                           | via RPC                                 |
| workspace_invitations    | A/O; target user                                  | via RPC                                 | via RPC                                           | –                                       |
| workspace_join_attempts  | –                                                 | via RPC                                 | –                                                 | –                                       |
| participants             | M                                                 | M if `members_can_add_guests`, else A/O | creator or A/O                                    | – (archive)                             |
| participant_contacts     | A/O + creator                                     | same as participants                    | A/O + creator                                     | A/O                                     |
| expense_categories       | M                                                 | A/O or perm                             | A/O or perm                                       | A/O or perm (FK restrict = only unused) |
| payment_methods          | system rows: all authenticated; custom: M         | A/O                                     | A/O                                               | A/O                                     |
| expenses                 | M (incl. soft-deleted for A/O & creator)          | M (`created_by = auth.uid()`)           | creator or payer-user, or A/O, or perm `edit_any` | – (soft delete via RPC)                 |
| expense_splits           | M                                                 | via expense RPC (M)                     | same as parent expense                            | same as parent expense                  |
| receipts                 | M                                                 | M (own upload)                          | –                                                 | uploader or A/O                         |
| settlements              | M                                                 | M if perm, else A/O                     | recorder or A/O                                   | – (void via RPC)                        |
| budgets (workspace)      | M                                                 | A/O or perm                             | A/O or perm                                       | A/O or perm                             |
| budgets (personal)       | owner only                                        | owner                                   | owner                                             | owner                                   |
| budget_categories        | follows budget                                    | follows budget                          | –                                                 | follows budget                          |
| budget_alerts            | follows budget                                    | definer only                            | –                                                 | –                                       |
| notifications            | self                                              | definer only                            | self (`read_at` only)                             | self                                    |
| notification_preferences | self                                              | self                                    | self                                              | self                                    |
| audit_logs               | M (A/O: all; members: expense/settlement history) | trigger only                            | –                                                 | –                                       |

**Storage**

| Bucket            | Visibility                    | Path                                       | Policy                                                                                                        |
| ----------------- | ----------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `receipts`        | private (signed URLs, 10 min) | `{workspace_id}/{expense_id}/{uuid}.{ext}` | read/insert: `private.is_member(foldername[1]::uuid)`; delete: uploader or A/O; mime + 10 MB limits on bucket |
| `avatars`         | public read                   | `{user_id}/{uuid}.{ext}`                   | write only when `foldername[1] = auth.uid()`                                                                  |
| `workspace-icons` | public read                   | `{workspace_id}/{uuid}.{ext}`              | write A/O                                                                                                     |

**Invitation code security**

- Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 symbols, no `0/O/1/I` confusion, no modulo bias) → 1,048,576 codes.
- Generated only in Postgres (`gen_random_bytes`), unique constraint + retry loop.
- Validation only in `preview_workspace_by_code` / `join_workspace` (definer). Input normalised (`upper(trim())`).
- **Rate limiting** in DB: max 5 failed attempts / 15 min and 20 / 24 h per user, 10 successful joins / hour; generic error message (no oracle about disabled vs. non-existent).
- Admin controls: regenerate (old code dies instantly), disable joining, require approval (join request flow).
- The code only creates a membership; all later access is decided by RLS on the membership row (removed members lose access immediately even if they still know the code).

**Other controls**: security headers (CSP, frame-ancestors, referrer-policy) in `next.config`, zod on every server action, open-redirect protection on `next` params, no secrets in `NEXT_PUBLIC_*`, `server-only` imports, Supabase leaked-password protection + email confirmation enabled.

**RLS testing**: migrations are executed in **PGlite** (in-process WASM Postgres) with a minimal `auth`/`storage` shim (`auth.uid()` reads `request.jwt.claims`), and Vitest switches `role authenticated` + claims to simulate owner/admin/member/outsider/removed-member. The same SQL also runs on real Supabase (CI with Supabase CLI or a staging project).

---

## 8. Folder structure

```
SplitMate/
├─ docs/                         ARCHITECTURE.md, CHECKLIST.md
├─ public/                       icons/, sw.js, offline.html
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                0001_extensions_enums.sql … (ordered, idempotent-safe)
│  ├─ seed.sql                   reference data only (currencies, payment methods)
│  └─ tests/                     SQL fixtures for RLS tests
├─ src/
│  ├─ app/
│  │  ├─ (marketing)/page.tsx                    landing
│  │  ├─ (auth)/login | register | forgot-password | reset-password | verify-email
│  │  ├─ auth/callback/route.ts  auth/confirm/route.ts  auth/signout/route.ts
│  │  ├─ (app)/layout.tsx                        protected shell (sidebar, topbar, bottom nav)
│  │  │  ├─ dashboard/                           cross-workspace dashboard
│  │  │  ├─ workspaces/ | workspaces/new | join/[[...code]]
│  │  │  ├─ w/[workspaceId]/                     workspace dashboard
│  │  │  │  ├─ expenses/ | expenses/new | expenses/[expenseId] | expenses/[expenseId]/edit
│  │  │  │  ├─ participants/ | settlements/ | budgets/ | reports/
│  │  │  │  ├─ members/ (user management) | categories/ | settings/
│  │  │  ├─ budgets/  (personal)   reports/  (cross-workspace)
│  │  │  ├─ notifications/   search/
│  │  │  └─ settings/profile | settings/notifications
│  │  ├─ api/reports/export/route.ts
│  │  ├─ manifest.ts  layout.tsx  globals.css  error.tsx  not-found.tsx
│  ├─ components/
│  │  ├─ ui/                     shadcn/ui primitives
│  │  ├─ layout/                 app-sidebar, topbar, mobile-bottom-nav, page-header
│  │  ├─ shared/                 money, date, empty-state, skeletons, confirm-dialog, data-table, pagination
│  │  ├─ charts/                 recharts wrappers
│  │  └─ features/               expenses/, participants/, settlements/, budgets/, workspaces/, reports/, notifications/
│  ├─ lib/
│  │  ├─ domain/                 money.ts, splits.ts, balances.ts, settlements.ts, budgets.ts, periods.ts (pure)
│  │  ├─ validation/             zod schemas per feature
│  │  ├─ supabase/               client.ts, server.ts, middleware.ts (+ admin.ts only if ever needed, server-only)
│  │  ├─ auth/                   getUser, requireUser, safe redirect
│  │  └─ utils/                  cn, format, errors
│  ├─ server/
│  │  ├─ queries/                typed read functions per feature
│  │  ├─ actions/                server actions per feature
│  │  └─ exports/                pdf/ (react-pdf documents), excel/ (ExcelJS builders), report-data.ts
│  ├─ hooks/                     use-realtime-notifications, use-debounce, use-media-query
│  ├─ types/                     database.ts (generated/maintained), domain.ts
│  └─ middleware.ts (or proxy.ts on Next 16)
├─ tests/
│  ├─ unit/                      splits, rounding, money, balances, settlements, budgets, schemas
│  ├─ db/                        PGlite: constraints, RPCs, RLS per role, invitation codes, guests
│  ├─ exports/                   PDF/XLSX generation (parse back & assert)
│  └─ e2e/                       Playwright (msedge): auth, flows, responsive viewports
├─ .env.example  README.md  next.config.ts  tsconfig.json  eslint.config.mjs  vitest.config.ts  playwright.config.ts
```

---

## 9. Development roadmap

| Phase                 | Deliverables                                                                                                                                                                                                 | Exit criteria                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 1 Architecture        | This document, checklist                                                                                                                                                                                     | Sign-off on open decisions (§12)                                   |
| 2 Foundation          | Next.js + TS strict + Tailwind + shadcn/ui + ESLint + Vitest; Supabase clients; middleware; auth pages (register, login, logout, verify, forgot/reset, Google); app shell (sidebar/topbar/bottom nav, theme) | `tsc`, lint, build green; auth works against your Supabase project |
| 3 Database & security | All migrations, RLS, storage buckets, helper functions, audit triggers, PGlite RLS test suite                                                                                                                | All RLS tests green for owner/admin/member/outsider/removed        |
| 4 Workspaces          | Create/list/switch, join by code (+ preview/confirmation), regenerate/disable, approvals, roles, members page, guests (dedupe + contacts), settings, categories, payment methods                             | DB + unit tests, manual flow verified                              |
| 5 Expense engine      | Domain split engine, expense form with live preview, on-behalf, receipts (compression), list with server pagination/filter/sort/search, details, history, duplicate, soft delete/restore                     | Split/rounding tests, RPC tests                                    |
| 6 Settlements         | Balances RPCs, pairwise + simplified suggestions, record/partial/full/void, history                                                                                                                          | Balance invariant tests                                            |
| 7 Budgets             | Budget CRUD (workspace/personal, periods, categories), progress RPC, alerts, analytics                                                                                                                       | Budget tests (incl. attribution, no double count)                  |
| 8 Dashboard & reports | Dashboards + charts + date filters, 10 report types, PDF + Excel export                                                                                                                                      | Export tests (parse generated files)                               |
| 9 Final features      | Notifications (realtime + preferences), profile settings, dark mode, PWA, global search, responsive polish                                                                                                   | E2E on mobile/tablet/desktop viewports                             |
| 10 QA & deploy        | Full test run, security review, perf (EXPLAIN on hot queries), README, env docs, Vercel guide, prod checklist                                                                                                | All checks green                                                   |

---

## 10. Dependencies

| Purpose    | Package                                                                                                                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework  | `next`, `react`, `react-dom`, `typescript`                                                                                                                                                                                                                                    |
| Styling/UI | `tailwindcss` (v4), `@tailwindcss/postcss`, shadcn/ui (Radix primitives: `radix-ui`), `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `next-themes`, `sonner` (toasts); search palette and drawers are built on Radix Dialog/Sheet (no `cmdk` / `vaul`) |
| Animation  | `motion` (Framer Motion; page transitions, staggered reveals, shared-layout nav highlights)                                                                                                                                                                                   |
| Forms      | `react-hook-form`, `zod`, `@hookform/resolvers`                                                                                                                                                                                                                               |
| Supabase   | `@supabase/supabase-js`, `@supabase/ssr`                                                                                                                                                                                                                                      |
| Dates      | `date-fns`, `@date-fns/tz`                                                                                                                                                                                                                                                    |
| Charts     | none – dependency-free CSS/SVG charts (`src/components/shared/charts.tsx`)                                                                                                                                                                                                    |
| Exports    | `exceljs` (styling, formulas, freeze panes, autofilter – SheetJS community build lacks styling), `@react-pdf/renderer` (server-side, paginated tables, fixed header/footer with page numbers, SVG charts)                                                                     |
| Utility    | `server-only`                                                                                                                                                                                                                                                                 |
| Dev/test   | `vitest`, `@electric-sql/pglite` (RLS/DB tests), `@playwright/test` (uses installed Edge), `eslint`, `eslint-config-next`, `prettier`                                                                                                                                         |

Not used (deliberately): ORMs (RLS must apply to every query), state libraries (RSC + server actions suffice), PWA plugins (hand-written service worker is small and safer), image-compression libs (canvas).

---

## 11. Supabase configuration requirements (you must provide / configure)

| Item                                   | Where                                                                                                                                   | Needed for                                  |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Project Settings → API                                                                                                                  | Everything                                  |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API                                                                                                                  | Everything                                  |
| `SUPABASE_SERVICE_ROLE_KEY`            | Project Settings → API (server env only)                                                                                                | **Optional** – only for "delete my account" |
| `NEXT_PUBLIC_SITE_URL`                 | Your value (`http://localhost:3000` locally, Vercel URL in prod)                                                                        | Auth redirects                              |
| Auth → URL configuration               | Site URL + redirect URLs (`/auth/callback`, `/auth/confirm`) for localhost and production                                               | Email links, OAuth                          |
| Auth → Email                           | "Confirm email" ON; email templates switched to `token_hash` links (`/auth/confirm?token_hash=…&type=…`) – templates provided in README | Verification, reset                         |
| Auth → SMTP                            | **Custom SMTP strongly recommended** (built-in sender is heavily rate-limited, test only)                                               | Production email                            |
| Auth → Google                          | Google Cloud OAuth client ID/secret + Supabase callback URL                                                                             | Google sign-in (optional)                   |
| Auth → Leaked password protection      | Enable (Pro plan)                                                                                                                       | Security                                    |
| Database                               | Run migrations (SQL editor, or `supabase db push` if CLI can be installed)                                                              | Schema                                      |
| Realtime                               | Add `notifications` (and optionally `expenses`) to `supabase_realtime` publication – done by migration                                  | Live notifications                          |
| Storage                                | Buckets created by migration (`receipts`, `avatars`, `workspace-icons`)                                                                 | Files                                       |

---

### Implementation notes (Phase 3)

Refinements made while writing the migrations; they supersede the tables above where they differ.

- **Writes to financial tables are RPC-only.** `expenses`, `expense_splits`, `settlements`, `budgets`, `budget_categories`, `workspace_members`, `workspace_invitations` have SELECT policies only and no write grants; their RPCs are `SECURITY DEFINER` with explicit permission checks (instead of invoker). DB constraints (sum trigger, composite FKs) still hold regardless of caller.
- **Column-level allow-list** for direct writes (e.g. `workspaces`: name/description/icon/currency only; `notifications`: `read_at` only). Ownership, join code, archive and actor columns are not writable by clients at all.
- `private.has_permission(ws, perm)` is the single write check; archived workspaces return `false` for everything except `view_reports`. `workspace_settings` is owner-only; payment methods use the `manage_categories` permission.
- No `citext`/`pgcrypto`: emails are stored lower-cased (`check (email = lower(email))`); join codes use bytes of `gen_random_uuid()`.
- Budget category filters use composite FKs `(workspace_id, budget_id)` / `(workspace_id, category_id)` instead of a trigger. `budget_alerts.level` 101 = exceeded.
- New tables in later migrations must enable RLS, `revoke all … from anon, authenticated`, and grant explicitly; the `schema hardening` tests fail otherwise.

### Implementation notes (Phase 4)

- **Migration 0009** adds the workspace RPCs (create/archive/restore, join preview/join, join settings, invitations, join requests, roles, removal, leave, ownership transfer, guests, duplicate detection). All are `SECURITY DEFINER`, `search_path = ''`, executable by `authenticated` only (hardening test checks no `PUBLIC` execute).
- **Error convention:** RPCs raise `P0001` with user-safe messages and `42501` for permission failures; `src/server/db-error.ts` passes those through, maps `23505`, and logs + hides everything else. Raw Postgres `permission denied …` / RLS messages are never shown.
- **Roles:** only the owner changes roles (`set_member_role`). Admins remove members/approve requests only when `admins_can_manage_members` is on. Exactly one owner; the owner must transfer ownership before leaving.
- **Rejoining:** members who were removed can rejoin with a code only through approval, even if the workspace normally admits instantly. Members who left rejoin under the normal join rules.
- **Invitations are in-app:** `invite_by_email` creates a pending invitation (+ notification if the email has an account); no email is sent. The invitee sees it on Workspaces/Dashboard.
- **Join code** is visible to every member (sharing is how people join); only managers can regenerate, disable or require approval. Join attempts are rate-limited in the DB.
- **Guests:** creator (with `add_guests`) or an admin can edit/archive; contacts are visible to admins and the creator only. `link_guest_to_member` (admin) moves the guest's history onto the member's participant and archives the guest.
- **Workspace icon** is an emoji or an uploaded image (owner/admin; resized to 256 px WebP/PNG in the browser, stored in the `workspace-icons` bucket at `{workspace_id}/{uuid}.{ext}`, previous object removed on replace/clear).
- `src/lib/permissions.ts` mirrors `private.has_permission` for UI gating only; `tests/db/permissions-parity.test.ts` asserts they agree for every role, settings variant and archive state.
- **Phase 5 must validate** that `payment_method_id` is a system method or belongs to the same workspace (the FK is not workspace-scoped). _(Done in `private.save_expense`.)_

### Implementation notes (Phase 5)

- **Migration 0010** adds `create_expense(workspace, payload)`, `update_expense(id, payload, expected_updated_at)`, `delete_expense` / `restore_expense` (soft delete), `list_expenses` (filters, search, sort, pagination, totals, caller's share) and `expense_history`. The RPC name is `delete_expense` (soft delete), not `soft_delete_expense` as listed in §2.4.
- **Split engine exists twice**: `src/lib/domain/splits.ts` (live preview + validation) and `private.compute_splits` (authoritative). `tests/db/expenses.test.ts` runs 250 random cases through both and asserts identical shares. Rounding: largest remainder; ties go to the earliest position (the list order in the form).
- **Stored inputs:** `expense_splits.input_*` keep what was typed (exact amount, percent in basis points, shares, adjustment) so edit/duplicate reproduce the form exactly.
- **Edit rules:** creator, the payer's user, or `edit_any_expense`; never on deleted expenses or archived workspaces. `update_expense` rejects a stale `expected_updated_at` ("changed by someone else") and only rewrites splits when they changed. Archived categories/methods/participants already on the expense stay valid on edit; new expenses require active ones.
- **Delete/restore:** admin/owner, or the creator with `delete_own_expense`. Deleted expenses are visible to the creator and admins (list toggle "Show deleted").
- **Income (migration 0016):** `expenses.kind` (`expense` | `income`) reuses the expense engine; the payer is the receiver and the category is optional for income. `list_expenses` gains `p_kind` and `total_income_minor` (`total_amount_minor` counts expenses only). Budgets, reports and spending stats filter `kind = 'expense'`.
- **Notifications:** on-behalf payer gets `expense_on_behalf`; other linked participants get `expense_created` / `expense_updated` / `expense_deleted`. The actor and former members are never notified.
- **Receipts:** max 10 per expense (DB trigger). Images are compressed in the browser (`src/lib/images.ts`); files upload in parallel straight to Storage, then one `attachReceiptsAction` call verifies the objects exist and inserts the rows (the client removes the objects if that fails). Viewing uses 10-minute signed URLs.
- **Mutation round trips:** an action that ends on another page calls `revalidateApp()` then `redirect()` itself, so the target page is rendered into the action response (one round trip). The client treats the resulting navigation error as success (`isNavigationError`, `useServerAction({ redirectToast })`) and never follows up with `router.push`/`router.refresh`.
- **History** groups audit rows of one transaction (same `created_at` + actor) into one event and renders field diffs + the new split breakdown (`buildHistory` in `expense-history.tsx`).

### Implementation notes (UI design system)

- **Tokens** live in `src/app/globals.css` (`@theme inline`): OKLCH indigo primary on cool ink neutrals for light and dark, `success` / `warning` / `chart-1…5` colours, `shadow-elev-1/2/3`. Utilities: `text-display`, `text-title`, `eyebrow`, `tabular`, `money` (tabular, tight tracking), `scrollbar-none`. Font: Inter via `next/font`.
- **Insights**: `src/server/queries/insights.ts` (`getSpendingByWorkspace(ids, range, bucket)`, `getWorkspaceSpending`, `listRecentActivity`) loads non-deleted expenses under RLS; the maths is pure and tested in `src/lib/domain/insights.ts` (`summariseRange`, `previousPeriod`, `summariseSpending`, `percentChange`, `shareOf`, `meterStatus`). The dashboard takes `?range=<preset>` (default this month), compares with the equally long previous period and charts the most-used currency only. All totals are integer minor units summed with the BigInt-guarded `sumMinor`; percentages use integer rounding.
- **Reports (Phase 8)**: migration 0013 adds `report_data` (aggregates for all 10 report types, gap-filled buckets), `report_transactions` and `report_settlements` (paged rows), all SECURITY DEFINER with `view_reports` checks (allowed in archived workspaces). `src/lib/reports` parses URL filters (`parseReportFilters`) and builds one `ReportDocument` (metrics, charts, tables, notes) that feeds the web view, the PDF and the workbook – the three outputs can't disagree. `GET /api/reports/export?format=pdf|xlsx&workspace=…` (Node runtime) re-checks auth/permission and returns an attachment with `Cache-Control: private, no-store`. Row limits: web paged, xlsx 10 000, pdf 2 000 (truncation noted in the document). Pages live at `/reports/[type]?workspace=<id>` (no `workspace` = all workspaces in one currency); the sidebar's Reports submenu lists the types, and the header holds the workspace switcher and one export menu. `/reports` and `/w/[id]/reports` redirect there. The scope (`resolveReportScope` in `src/lib/reports/scope.ts`) is resolved from one cached `listReportWorkspaces()` call, and the report data loads in parallel with labels and currency formats.
- **PDF**: `@react-pdf/renderer` with Geist 400/500/600/700 embedded from `src/lib/export/fonts` (SIL OFL, licence alongside; traced via `outputFileTracingIncludes`). react-pdf's page breaking is quadratic on long flows, so tables over 20 rows are pre-split into explicit pages by an estimated wrapped-row height, with repeated headers and "Page X of Y". Geist has no Devanagari/CJK glyphs.
- **Excel**: `exceljs`; a Summary sheet plus one sheet per table with frozen header rows, auto-filters, money/percent/date number formats and `SUBTOTAL(109, …)` totals (cached values included).
- **Charts** are dependency-free (`src/components/shared/charts.tsx`): `ColumnChart` (CSS grid, accessible table fallback), `StackedBar`, `Sparkbars`. `formatMoneyCompact` is display-only.
- **Shared UI**: `StatCard` + `ChangeChip`, `ProgressMeter` (`tone="status"` maps ok/warning/complete/over – reused by budgets in Phase 7), `EmptyState` (`card` / `inline`), `PageHeader` (`as="h1"` for top-level pages, `as="h2"` inside the workspace shell, whose header owns the h1). The theme toggle switches light/dark in one click (`enableSystem={false}`); the workspace header shows the join code (click to copy).
- **Navigation** is configured in `src/components/layout/nav-config.ts` (main, workspace and account sections; every area is built, so the former `soon` flag is gone).
- **Colour & motion**: a faint indigo/teal wash on `body`, `text-gradient` page titles and `accent-top` card strips (`globals.css`). `StatCard` takes a `tone` (primary, teal, amber, rose, violet, success, warning, danger); table headers, totals and row hovers are tinted with the primary colour; signed report columns show gains in green and losses in red. Animation uses `motion` (`motion/react`): `PageTransition` in the `template.tsx` files of `(app)`, `(auth)`, `w/[workspaceId]` and `reports`, `Stagger` for card grids and report sections, and `layoutId` for the sliding sidebar highlight and workspace tab underline. Charts and meters grow in with CSS keyframes (`animate-grow-y` / `animate-grow-x`, `motion-safe:` only). `MotionConfig reducedMotion="user"` honours the OS reduced-motion setting.
- **Workspace sections**: one list, `workspaceSections()` in `nav-config.ts`, feeds three views. Phones get a dropdown, `sm` and wider get tabs, and the sidebar shows a submenu under the open workspace. The sidebar and mobile sheet use the `scrollbar-thin` utility.

### Implementation notes (Phase 9)

- **Notifications**: rows are written only by `private.notify` (DB triggers / definer RPCs), which skips types the recipient disabled in `notification_preferences`. Clients may update `read_at` only. `NotificationsProvider` (app layout) seeds the unread count from the server, subscribes to Realtime `INSERT`s filtered by `user_id` (after `realtime.setAuth()` so RLS applies), shows a toast with a safe in-app link (`safeNotificationLink` accepts relative paths only) and re-counts when the tab becomes visible. The bell loads the latest items when opened; `/notifications` is paged with read/unread filters and bulk actions; `/settings/notifications` toggles per-type in-app delivery.
- **Profile settings** (`/settings/profile`): name, preferred currency, time zone (IANA, validated with `Intl` in the browser and `pg_timezone_names` in the DB; legacy ICU names such as `Asia/Calcutta` are canonicalised), date format (used by `formatDay` everywhere), avatar (`avatars/{uid}/{uuid}.{ext}`, resized in the browser, old object removed) and light/dark appearance (stored on the profile and synced on sign-in by `ThemeSync`; `system` only means "never chosen").
- **Search**: migration 0014 adds `search_all(query, limit)` – one definer RPC returning expenses, settlements, budgets, workspaces, participants and categories the caller can see (visibility mirrors RLS; tested in `tests/db/search.test.ts`), with LIKE wildcards escaped and a trigram index on `lower(expenses.title)`. The palette (`Ctrl/⌘ K` or `/`) is a Radix dialog with combobox/listbox ARIA, debounced queries that ignore stale responses, and "Go to" page shortcuts.
- **PWA**: `app/manifest.ts`, PNG icons rendered from the brand mark (`/icons/[name]`, static), `apple-icon`, `icon.svg`. `public/sw.js` caches only the offline page, icons and hashed `/_next/static` assets; navigations are network-first with an `/offline` fallback and **no API or page data is ever cached** (financial data stays live and private). The worker is registered in production only and served with `no-store`. `InstallPrompt` uses `beforeinstallprompt` (iOS gets an "Add to Home Screen" hint) and is snoozed for 30 days when dismissed.
- **Brand & link previews**: the mark is a gradient tile with a coin split in two (`LogoMark`, `src/lib/brand.tsx` for `ImageResponse`). `app/opengraph-image.tsx` renders the 1200×630 preview card; `metadataBase` comes from `NEXT_PUBLIC_SITE_URL` (fallback `VERCEL_PROJECT_PRODUCTION_URL`) so `og:image` is absolute. Shared `/join/CODE` links redirect signed-out visitors (and crawlers) to `/login?next=/join/CODE`, whose metadata says "Join a workspace on SplitMate" and keeps the card image. The proxy skips preview images and PWA assets so crawlers never hit an auth redirect.

### Implementation notes (Phase 10)

- **Test layers**: `tests/unit` (pure logic, config/headers, proxy matcher), `tests/db` (PGlite + Supabase shim: migrations, RLS, every RPC, TS↔SQL parity, index usage), `tests/exports` (PDF/XLSX) – all via `npm run check`; `tests/e2e` (Playwright on installed Edge, desktop + 390 px) against a production build via `npm run test:e2e`. Signed-in E2E specs run only when `E2E_EMAIL` / `E2E_PASSWORD` are set (they use the live project).
- **Security review**: RLS on every table, `anon` has no grants, client writes limited to an allow-list of tables/columns, every public function is `SECURITY DEFINER` with `search_path = ''` and no `PUBLIC`/`anon` execute (all enforced by `tests/db/rls.test.ts`). Headers (CSP without `unsafe-eval` in production, `frame-ancestors 'none'`, HSTS, nosniff, referrer and permissions policies, no `X-Powered-By`) are asserted in `tests/unit/security-config.test.ts` and E2E. No service-role key is used by the app; redirects use `safeRedirectPath`; DB errors are mapped to safe messages.
- **Performance review**: `tests/db/performance.test.ts` checks that every foreign key is indexed and runs `EXPLAIN` on the hot paths (expense listing, title and participant search, notification feed and unread count, splits per participant) to assert the intended indexes are used. Pages load their data in parallel, mutations revalidate once, and `staleTimes.dynamic = 30` reuses client copies. `next dev` compiles routes on demand and is several times slower than `next build && next start`; judge speed on a production build.

---

## 12. Architectural risks & open decisions

Items 1, 2, 4, 5, 9, 13 resolved by D1–D6 above; table kept for history.

| #   | Risk / gap                                                                                                                                          | Proposed handling                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Multi-currency**: no FX source specified                                                                                                          | Expenses may use any currency; balances, settlements, budgets and reports are computed **per currency**, never converted. FX conversion needs a rates provider + key (out of scope unless requested).                                              |
| 2   | **Single payer** per expense (spec says "Paid by")                                                                                                  | v1 supports one payer. Multi-payer would need an `expense_payers` table – can be added later without breaking splits.                                                                                                                              |
| 3   | **4-character codes are low-entropy** (~1 M combinations)                                                                                           | DB rate limiting, generic errors, verified-email accounts only, regenerate/disable, optional approval. Recommend enabling "require approval" for sensitive workspaces.                                                                             |
| 4   | **Income tracking** mentioned only as "if enabled"                                                                                                  | Not modelled in v1; dashboard hides the card. Can add `incomes` table later. Confirm.                                                                                                                                                              |
| 5   | **Refunds / negative amounts**                                                                                                                      | Rejected (amount > 0). Refunds can be recorded as a reverse settlement. Confirm.                                                                                                                                                                   |
| 6   | **Email delivery**                                                                                                                                  | In-app notifications only; Supabase Auth emails need custom SMTP in prod. Email-invite = in-app invite for already-registered emails (plus shareable code).                                                                                        |
| 7   | **PostgREST 1 000-row cap**                                                                                                                         | Exports fetch in pages of 1 000; hard cap 50 000 rows per export with user message.                                                                                                                                                                |
| 8   | **Tooling on this machine**: no Docker / Supabase CLI, Deno blocked, npm via Artifactory (cold-cache 404s), shadcn registry may be blocked by proxy | PGlite for DB/RLS tests; no Edge Functions in core; retry installs; if shadcn CLI is blocked, components are added as source (they are copy-in code anyway). Types in `src/types/database.ts` maintained by hand until CLI generation is possible. |
| 9   | **Workspace deletion**                                                                                                                              | Hard delete with cascade after typed-name confirmation (owner only). Alternative: archive. Confirm.                                                                                                                                                |
| 10  | **Members leaving with open balances**                                                                                                              | Allowed with warning; participant & balances persist. Owner must transfer ownership before leaving.                                                                                                                                                |
| 11  | **Dates & time zones**                                                                                                                              | `expense_date` is a calendar `date` (no TZ shift); period/dashboard ranges computed in the user's profile time zone.                                                                                                                               |
| 12  | **HEIC receipts** (iPhone)                                                                                                                          | Browser canvas can't decode HEIC in most browsers → uploaded uncompressed if ≤ 10 MB, otherwise rejected with guidance.                                                                                                                            |
| 13  | **Shares as integers only**                                                                                                                         | Decimal shares (e.g. 1.5) not supported in v1; percentage/adjustment cover those cases.                                                                                                                                                            |
| 14  | **Recurring expenses, multi-language, offline writes**                                                                                              | Not requested → out of scope. PWA caches the shell/static assets only (financial data is always live).                                                                                                                                             |
