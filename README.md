# SplitMate

**Split shared expenses, settle up and stay on budget, for trips, homes, teams and your own spending.**

SplitMate is a mobile-first web app. Each group gets its own workspace, and people join it with a 4-character code or link. Members record who paid for what, and SplitMate works out who owes whom and the fewest payments needed to settle up. It also tracks budgets and produces reports you can export to PDF or Excel. It installs like a native app on phones and desktops.

**Stack:** Next.js 16 (App Router, React 19, Server Actions) · TypeScript · Tailwind CSS v4 + shadcn/ui · Supabase (Postgres, Auth, Storage, Realtime) · Vitest + PGlite · Playwright · Vercel.

## Contents

1. [What is SplitMate?](#1-what-is-splitmate) _(non-technical)_
2. [Technical overview](#2-technical-overview)
3. [Local setup](#3-local-setup)
4. [Supabase setup](#4-supabase-setup)
5. [GitHub and the database migration action](#5-github-and-the-database-migration-action)
6. [Scripts and tests](#6-scripts-and-tests)
7. [Deploying to Vercel](#7-deploying-to-vercel)
8. [Production checklist](#8-production-checklist)
9. [Troubleshooting](#9-troubleshooting)
10. [Further documentation](#10-further-documentation)

---

## 1. What is SplitMate?

### 1.1 Who it is for

- **Friends travelling together:** log fuel, hotels and meals as you go, then settle once at the end.
- **Flatmates and families:** rent, groceries and utilities, with monthly budgets per category.
- **Couples:** shared spending kept apart from personal spending.
- **Clubs, teams and events:** a shared kitty, with admins controlling who can do what.
- **Individuals:** personal budgets that count only _your_ share of shared expenses.

### 1.2 What you can do

| Area                     | Highlights                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Workspaces**           | One per trip, home or team, each with its own name, icon, currency and categories. Invite people with a **4-character join code** (e.g. `K7QM`), a shareable `/join/K7QM` link or an email invitation. Owners can regenerate or disable the code and require approval before people join. Finished workspaces are archived (read-only), never deleted.                                                                                                       |
| **Expenses**             | Amount, description, category, payment method, date, notes and receipt photos/PDFs. Anyone can be recorded as the payer, so you can log on someone's behalf. Five split methods with a live preview. Every change is kept in an edit history. Expenses can be duplicated, deleted and restored. **Income** (a refund, deposit or prize one person received for the group) is shared with chosen members the same way; it is left out of budgets and reports. |
| **Guests**               | Add people who have no account, such as a friend's partner on the trip. They take part in splits and balances like everyone else. If they sign up later, their guest record can be linked to their account, and their history comes with it.                                                                                                                                                                                                                 |
| **Balances & settle up** | See who owes whom in each workspace and across all of them. SplitMate suggests the fewest payments that clear every debt. Record full or partial settlements, several at once (e.g. everyone pays the organiser ₹2,000), and void them if they were entered by mistake.                                                                                                                                                                                      |
| **Budgets**              | Workspace budgets, such as "Trip food ₹20,000", and personal budgets, such as "My eating out ₹5,000 per month". Periods can be weekly, monthly, yearly or custom, for all categories or chosen ones. Alerts fire at 50 %, 75 %, 90 % and 100 % and when a budget is exceeded. Each budget shows progress, daily pace, a projection and past periods.                                                                                                         |
| **Dashboard & reports**  | Dashboard totals and charts. Ten reports: Overview, Categories, People, Spending trend, Workspaces, Payment methods, Balances, Settlements, Budgets and Transactions. Each can be filtered by date range, workspace, category, person and payment method, and exported to **PDF** or **Excel**.                                                                                                                                                              |
| **Notifications**        | An in-app bell that updates live, for new expenses, settlements, join requests, budget alerts and more. You can turn off each notification type.                                                                                                                                                                                                                                                                                                             |
| **Search**               | Press <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> to search expenses, workspaces, people and pages from anywhere.                                                                                                                                                                                                                                                                                                                                            |
| **Personalisation**      | Profile photo, default currency, time zone (default Asia/Kolkata), date format (`dd/MM/yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd`, `dd MMM yyyy`) and light/dark/system theme.                                                                                                                                                                                                                                                                                        |
| **Works everywhere**     | Responsive from 360 px phones to wide desktops. Mobile has a bottom navigation bar, and it installs as an app (PWA). Shared links show a branded preview card in WhatsApp, Slack, Teams and similar apps.                                                                                                                                                                                                                                                    |

Supported display currencies: INR, USD, EUR, GBP, AED, SGD, AUD, CAD, NZD, CHF, SAR, NPR, LKR, BDT, MYR, THB and ZAR. New workspaces get 15 default categories (Food & Dining, Groceries, Transport, Fuel, Travel, Accommodation, Rent, Utilities, Shopping, Entertainment, Health, Education, Personal Care, Gifts, Other) and 7 payment methods (Cash, UPI, Credit Card, Debit Card, Bank Transfer, Wallet, Other). Workspaces can add their own of both.

### 1.3 Key ideas

| Term                 | Meaning                                                                                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Workspace**        | A group with its own expenses, people, budgets and settings.                                                                                                                                                                      |
| **Member**           | A signed-up user who has access to a workspace.                                                                                                                                                                                   |
| **Guest**            | A person without an account who still shares costs. Only members can sign in and see the workspace.                                                                                                                               |
| **Participant**      | Anyone who can pay or owe money in a workspace, whether a member or a guest.                                                                                                                                                      |
| **Balance**          | Positive means the group owes you; negative means you owe the group. It is calculated as _what you paid − your share of expenses − income you received + your share of income + settlements you sent − settlements you received_. |
| **Settlement**       | A recorded payment from one person to another, made outside the app (cash, UPI, bank transfer). It reduces both people's balances. Refunds are recorded as settlements too.                                                       |
| **Workspace budget** | A limit on the group's **total** spending, counting full expense amounts.                                                                                                                                                         |
| **Personal budget**  | A limit on **your share** of spending, across one or all of your workspaces. Only you can see it.                                                                                                                                 |

**Split methods**, using a ₹1,000 dinner shared by Asha, Ben and Chen as the example:

| Method         | You enter                                  | Result (Asha / Ben / Chen)           |
| -------------- | ------------------------------------------ | ------------------------------------ |
| **Equal**      | Who is included                            | 333.34 / 333.33 / 333.33             |
| **Exact**      | Each person's amount                       | 500 / 300 / 200                      |
| **Percentage** | Each person's % (must total 100)           | 50 % / 30 % / 20 % → 500 / 300 / 200 |
| **Shares**     | Units such as 2 : 1 : 1 (decimals allowed) | 500 / 250 / 250                      |
| **Adjustment** | Extra on top of an equal split             | Asha +100 → 400 / 300 / 300          |

Odd paise are given out fairly, never lost, so the shares always add up exactly to the expense amount.

### 1.4 A typical journey

1. **Sign up** with email and password, then confirm your email. You can also use Google if it is enabled.
2. **Create a workspace**, e.g. "Goa trip", and share its join code or link in your group chat. Friends who open the link see a preview card, sign in and join. If you turned on approval, you approve them first.
3. **Add guests** for anyone who will not sign up.
4. **Log expenses** as they happen: who paid, how much, and how to split it. Attach a photo of the bill if you like.
5. **Check balances.** The Settle up page shows suggested payments, e.g. "Ben pays Asha ₹1,250".
6. **Record settlements** when people pay each other. When everyone is at zero, you are settled.
7. **Budgets** warn you as spending approaches the limit, and **reports** let you export a PDF summary or an Excel sheet for your records.
8. **Archive** the workspace when the trip is over. It stays readable for reference.

### 1.5 Roles and permissions

| Role       | Can do                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**  | Everything: workspace settings, join code, roles, transferring ownership, archiving and restoring. Each workspace has exactly one owner.        |
| **Admin**  | Everything except owner-only actions. Managing members (approving, removing, changing roles) depends on the _Admins can manage members_ switch. |
| **Member** | View the workspace and add expenses. The switches below control the rest.                                                                       |

Switches in Workspace → Settings → Permissions (owners and admins always have these abilities):

| Members can…              | Default |
| ------------------------- | ------- |
| Add guests                | on      |
| Edit anyone's expenses    | off     |
| Delete their own expenses | on      |
| Record settlements        | on      |
| Manage budgets            | off     |
| View reports              | on      |
| Manage categories         | off     |

An **archived** workspace is read-only for everyone until the owner restores it.

### 1.6 Privacy and safety

- Only members of a workspace can see its data. This is enforced by the database itself, not just the app screens. A removed member loses access immediately.
- Personal budgets and notification settings are visible only to you.
- Receipts are stored privately and shown through links that expire after 10 minutes.
- Join codes cannot be guessed at scale. Failed attempts are limited to 5 per 15 minutes and 20 per day per user, and owners can regenerate or disable a code at any time.
- Passwords are hashed and stored by Supabase Auth. SplitMate never stores them, and the offline cache never holds financial data.

### 1.7 Installing on your phone or computer

- **Android (Chrome):** open the site and tap _Install app_ in the prompt or the ⋮ menu.
- **iPhone/iPad (Safari):** tap Share → _Add to Home Screen_.
- **Desktop (Edge/Chrome):** click the install icon in the address bar.

The installed app opens full-screen with the SplitMate icon. Without a connection it shows an offline page. Data needs a connection, so you never see stale balances.

### 1.8 Current limitations (by design)

- **No currency conversion.** A workspace's currency is a label for display. Amounts in different currencies are never added together.
- **One payer per expense.** If two people paid, record two expenses.
- **No income tracking.** SplitMate tracks spending, not earnings.
- **Amounts must be positive.** Refunds and paybacks are recorded as settlements.
- No recurring expenses, no offline editing, and English only for now.

---

## 2. Technical overview

Full design, decisions (D1–D8) and the complete schema are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Progress is tracked in [docs/CHECKLIST.md](docs/CHECKLIST.md).

### 2.1 Stack

| Layer     | Technology                                                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Framework | Next.js 16 App Router, React 19 Server Components and Server Actions, `proxy.ts` for session refresh                       |
| Language  | TypeScript (strict, `noUncheckedIndexedAccess`)                                                                            |
| UI        | Tailwind CSS v4, shadcn/ui (Radix), lucide-react, next-themes, sonner (toasts), motion; charts are dependency-free SVG/CSS |
| Forms     | react-hook-form + zod 4. The same schemas validate on the client and in the server actions                                 |
| Dates     | date-fns + `@date-fns/tz` (per-user time zone)                                                                             |
| Backend   | Supabase: Postgres (RLS, RPCs, triggers), Auth, Storage, Realtime via `@supabase/supabase-js` + `@supabase/ssr`            |
| Exports   | `@react-pdf/renderer` (embedded Geist fonts) and `exceljs`                                                                 |
| Tests     | Vitest, PGlite (real migrations in in-memory Postgres), Playwright                                                         |
| Hosting   | Vercel (app) + Supabase (data)                                                                                             |

### 2.2 Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React client components]
    SW[Service worker<br/>offline page + static assets]
  end
  subgraph Vercel["Vercel (Next.js)"]
    PX[proxy.ts<br/>session refresh + route guard]
    RSC[Server Components<br/>src/server/queries]
    SA[Server Actions<br/>src/server/actions]
    API[/api/reports/export<br/>PDF · XLSX/]
    OG[OG images, manifest, icons]
  end
  subgraph Supabase
    AUTH[Auth]
    PG[(Postgres<br/>RLS · RPCs · triggers)]
    ST[Storage<br/>receipts · avatars · workspace-icons]
    RT[Realtime<br/>notifications]
  end
  UI -->|navigation| PX --> RSC
  UI -->|forms| SA
  UI -->|download| API
  RSC --> PG
  SA -->|RPC / allow-listed writes| PG
  API --> PG
  UI -->|direct upload, own folder| ST
  UI <-->|postgres_changes| RT
  PX --> AUTH
```

How a request flows:

1. **Reads:** Server Components call typed query functions in `src/server/queries`. They use the user's own session, so RLS limits every row to what that user may see.
2. **Writes:** forms call Server Actions in `src/server/actions`. Each action validates input with zod and then calls a Postgres RPC (`SECURITY DEFINER`, permission-checked, transactional) or an allow-listed table write. The result comes back as a typed `ActionResult`. Database errors are mapped to friendly messages in `src/server/db-error.ts`.
3. **Business rules live in the database** (split sums, permissions, rate limits, audit). The TypeScript copies in `src/lib/domain` power the live previews and are parity-tested against the SQL.
4. **Realtime:** the notification bell subscribes to `notifications` inserts for the signed-in user.

### 2.3 Data model (summary)

| Group          | Tables                                                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Reference      | `currencies`, `payment_methods` (system + per workspace)                                                                                      |
| People         | `profiles` (incl. currency, time zone, date format and theme preferences), `notification_preferences`                                         |
| Workspaces     | `workspaces`, `workspace_settings`, `workspace_members`, `workspace_invitations` (email invites and join requests), `workspace_join_attempts` |
| Participants   | `participants` (members and guests), `participant_contacts` (guest contact details)                                                           |
| Expenses       | `expense_categories`, `expenses`, `expense_splits`, `receipts`                                                                                |
| Money movement | `settlements`                                                                                                                                 |
| Budgets        | `budgets`, `budget_categories`, `budget_alerts`                                                                                               |
| Activity       | `notifications`, `audit_logs`                                                                                                                 |

That is 21 tables in total.

Members and participants are separate on purpose. `workspace_members` controls **access**, while `participants` is the **financial identity**. A guest is a participant with `user_id = null`, and `link_guest_to_member` merges a guest into a member account.

### 2.4 Money, splits, balances and budgets

- **Money** is stored as `bigint` minor units with a fixed 2-decimal scale (`₹12.34` → `1234`), so there is no floating-point arithmetic. All amounts must be greater than 0.
- **Splits:** percentages are stored in basis points and shares as decimals. Rounding uses the largest-remainder method, so the shares always add up exactly to the amount. A deferred constraint trigger rejects any expense whose splits don't add up. `src/lib/domain/splits.ts` implements the same engine as the SQL, and parity tests compare them.
- **Balances:** `net = paid − owed − income received + income share + settlements sent − settlements received`, per participant per workspace. An income entry is an `expenses` row with `kind = 'income'`: the receiver owes each person in its split their share. **Settle-up suggestions** greedily match the largest debtor with the largest creditor, which gives at most _n − 1_ payments. Over-payments produce a warning instead of being blocked.
- **Budgets:** workspace budgets count full expense amounts, and personal budgets count the user's own share. Periods are resolved in the user's time zone. Each alert threshold fires once per budget window, recorded in `budget_alerts`.

### 2.5 Security model

- **Row Level Security on every table.** The `anon` role has no grants. Authenticated users can write directly only to allow-listed columns, and everything else goes through RPCs.
- **RPCs** are `SECURITY DEFINER` with `search_path = ''`. They check `private.has_permission()`, which is the source of truth; the UI mirror is `src/lib/permissions.ts`.
- **No service-role key** exists anywhere in the app.
- **Auth:** `proxy.ts` refreshes the session cookie and redirects protected routes to `/login?next=…`. Email links use `token_hash` verification (`/auth/confirm`), and OAuth uses `/auth/callback`. `next` redirects only accept same-site paths (`safeRedirectPath`).
- **Join codes** use 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, which avoids look-alike characters. Failed attempts are rate-limited (5 per 15 min, 20 per 24 h), successful joins are capped at 10 per hour, and workspace creation is capped at 10 per hour.
- **Storage:** `receipts` is private and served through 10-minute signed URLs, accepting JPEG, PNG, WebP or PDF up to 10 MB. `avatars` and `workspace-icons` are public-read with owner-only writes, accepting JPEG, PNG or WebP up to 2 MB. Bucket limits are enforced by Supabase.
- **HTTP headers** (set in `next.config.ts`): Content-Security-Policy (no `unsafe-eval` in production), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, Referrer-Policy and Permissions-Policy.
- **Audit:** triggers write sensitive changes to `audit_logs`. The `expense_history` RPC turns these into a field-level history for each expense.

### 2.6 Notifications, search, PWA and link previews

- **Notifications** are written inside the database RPCs (`private.notify`), so they cannot be forged from the client. They are filtered by per-type preferences and streamed over Supabase Realtime.
- **Search:** the `search_all` RPC (migration 0014) searches only data the caller can see, backed by trigram indexes on expense titles and participant names.
- **PWA:** the manifest and icons are generated by the app (`src/app/manifest.ts`, `src/app/apple-icon.tsx`, `src/app/icons/[name]`). `public/sw.js` caches **only** the offline page and static assets, never API or financial data, and is served with `Cache-Control: no-store`.
- **Link previews:** Open Graph and Twitter images are generated with `next/og`. `/join/CODE` links get an invite-specific title, and their absolute URLs come from `NEXT_PUBLIC_SITE_URL`.

### 2.7 Performance

- Server Components handle data loading, so most pages send little client-side JavaScript. Heavy libraries (PDF, Excel) load only in the export route.
- Queries are indexed. DB tests confirm that hot queries use their indexes, and aggregation runs in SQL (RPCs) rather than in JavaScript.
- Fonts are self-hosted (Geist via `next/font`). Long lists and reports are paginated, and receipt previews use short-lived signed URLs that are never cached.

### 2.8 Testing

| Layer      | Tool                                 | Covers                                                                                              |
| ---------- | ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Unit       | Vitest                               | Money, splits, balances, budgets, validation, permissions, formatting, security headers/CSP         |
| Database   | Vitest + PGlite                      | All migrations from scratch, RLS for every role, RPCs, triggers, TS↔SQL parity, index usage         |
| Exports    | Vitest                               | PDF and XLSX generation                                                                             |
| End-to-end | Playwright (desktop + 390 px mobile) | Public pages, auth flows, invite previews, PWA assets, headers; signed-in flows with a test account |

`npm run check` currently runs 26 test files with about 400 tests. No Docker is needed, because PGlite runs the real migrations in-process with a small Supabase shim (`tests/db/supabase-shim.sql`).

### 2.9 Project layout

```
.github/workflows/db-migrate.yml   manual "Database migrations" GitHub Action
docs/                              ARCHITECTURE.md (design), CHECKLIST.md (progress)
public/sw.js                       service worker (offline page + static assets only)
scripts/                           db type generation (runs migrations in PGlite)
src/app/                           routes: (marketing) landing · (auth) login/register/forgot/reset/verify
                                   (app) dashboard, workspaces, w/[workspaceId]/{expenses,settlements,
                                   budgets,reports,members,participants,categories,settings}, budgets,
                                   reports, notifications, settings/{profile,notifications}, join/[code]
                                   auth/{callback,confirm,signout} · api/reports/export · offline
                                   opengraph-image, manifest, apple-icon, icons/[name]
src/components/ui/                 shadcn/ui primitives
src/components/features/<area>/    auth, workspaces, expenses, settlements, budgets, reports,
                                   notifications, search, settings
src/components/{layout,shared,brand,pwa}/  shell (sidebar, topbar, mobile nav), shared widgets, logo
src/lib/domain/                    money, splits, balances, budgets, insights (pure TS)
src/lib/{validation,format,reports,export,supabase}/  zod schemas, formatting, report builders, PDF/XLSX, clients
src/server/queries/                'server-only' reads
src/server/actions/                Server Actions (writes)
src/proxy.ts                       session refresh + route protection
supabase/migrations/               15 ordered SQL migrations (schema, RLS, RPCs, storage, realtime)
tests/{unit,db,exports,e2e}/       Vitest suites and Playwright specs
```

---

## 3. Local setup

### 3.1 Prerequisites

- **Node.js ≥ 20.9** (24 LTS recommended) and npm.
- **Git.**
- A **Supabase project.** The free tier is enough; create one at [supabase.com](https://supabase.com).
- For E2E tests, **Microsoft Edge**, or Chromium installed with `npx playwright install chromium`.

### 3.2 Steps

```bash
git clone <your-repo-url> splitmate && cd splitmate
npm install
cp .env.example .env.local   # then fill in the values below
# apply the database migrations (section 4.2 or 5)
npm run dev                  # http://localhost:3000
```

Open `http://localhost:3000`, register, then click the link in the confirmation email. To run without email confirmation locally, turn _Confirm email_ off in Supabase.

> **Dev mode is slow by design.** `next dev` compiles each route on first visit and skips production optimisations, so pages can take seconds to open. To judge real speed run `npm run build && npm run start`.

Behind a TLS-inspecting corporate proxy Node may fail with `SELF_SIGNED_CERT_IN_CHAIN` (and the app can't reach Supabase). Use the OS certificate store: `npm config set "node-options=--use-system-ca" --location=user`.

### 3.3 Environment variables

The variables are validated at startup by zod in `src/lib/env.ts`. If one is missing or invalid, the app stops with a message listing the problem. `NEXT_PUBLIC_*` values are inlined into the browser bundle **at build time**, so rebuild or redeploy after changing them.

| Variable                               | Required | Description                                                                                                                                                                             |
| -------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | yes      | Supabase → Project Settings → API → Project URL                                                                                                                                         |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes      | Supabase → Project Settings → API keys → publishable key (safe for the browser; RLS protects the data)                                                                                  |
| `NEXT_PUBLIC_SITE_URL`                 | prod     | Public origin without trailing slash, e.g. `https://splitmate.example.com`. Used for auth email links **and absolute link-preview (Open Graph) URLs**. Locally `http://localhost:3000`. |
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`      | no       | `true` shows "Continue with Google" (configure the provider first)                                                                                                                      |
| `E2E_EMAIL`, `E2E_PASSWORD`            | no       | Test account for the signed-in Playwright specs                                                                                                                                         |
| `E2E_BASE_URL`                         | no       | Run Playwright against an already deployed URL instead of a local build                                                                                                                 |

The app never uses the service-role key. Don't add it to the environment.

Example `.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxxxxxxxxxx
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=false

# Optional, for signed-in Playwright tests
# E2E_EMAIL=e2e@example.com
# E2E_PASSWORD=...
```

Where each value is configured:

| Variable                                                           | Local (`.env.local`) | Vercel                   | GitHub (environment secret) |
| ------------------------------------------------------------------ | -------------------- | ------------------------ | --------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✔                    | ✔ Production (+ Preview) | –                           |
| `NEXT_PUBLIC_SITE_URL`                                             | ✔                    | ✔ production domain      | –                           |
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`                                  | optional             | optional                 | –                           |
| `E2E_*`                                                            | optional             | –                        | –                           |
| `SUPABASE_DB_URL` (Postgres connection string)                     | –                    | –                        | ✔ (section 5)               |

`.env.local` is git-ignored. Never commit database passwords or connection strings.

---

## 4. Supabase setup

### 4.1 Create the project

1. Create a project at [supabase.com/dashboard](https://supabase.com/dashboard). Pick the region closest to your users (e.g. Mumbai `ap-south-1` for India) and save the **database password**, which the migration action needs.
2. Under **Project Settings → API**, copy the Project URL and the **publishable** key into `.env.local`.

### 4.2 Database

Apply the migrations **in order**. There are three ways to do it:

- **SQL Editor:** paste each file and click Run.
- **GitHub Actions:** the _Database migrations_ workflow (recommended; see section 5).
- **Supabase CLI:** `supabase db push`, if you use the CLI.

The migration files are:

```
supabase/migrations/20261206000001_foundation.sql
…
supabase/migrations/20261206000016_income.sql
```

They create all tables, RLS policies, RPCs, the `receipts` / `avatars` / `workspace-icons` storage buckets and their policies, and add `notifications` to the `supabase_realtime` publication. Each file is applied once; newer files depend on older ones.

| File   | Contents                                                                         |
| ------ | -------------------------------------------------------------------------------- |
| `0001` | Schemas, extensions (`pg_trgm`), enums, shared trigger functions                 |
| `0002` | Reference data (currencies) and user profiles                                    |
| `0003` | Workspaces, membership, invitations, participants (members + guests)             |
| `0004` | Payment methods, categories (with defaults), expenses, splits, receipts          |
| `0005` | Settlements and budgets                                                          |
| `0006` | Notifications and audit log                                                      |
| `0007` | Access helpers (`private.has_permission`), Row Level Security, privileges        |
| `0008` | Storage buckets and policies, realtime publication                               |
| `0009` | Workspace, membership, invitation and guest RPCs (join codes, rate limits)       |
| `0010` | Expense engine: split computation, expense RPCs, listing, history, receipt limit |
| `0011` | Balances and settlements                                                         |
| `0012` | Budgets: CRUD, period windows, progress, history, threshold alerts               |
| `0013` | Reporting: filtered aggregates, transaction and settlement ledgers               |
| `0014` | Global search (`search_all`) and its indexes                                     |
| `0015` | Record several settlements at once (`record_settlements`)                        |
| `0016` | Income entries (`expenses.kind`), income-aware balances and expense list         |

After schema changes, regenerate the TypeScript types with `npm run db:types` (a test fails if they are stale). To add a migration, create `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` (lower-case name, no `BEGIN`/`COMMIT`; the runner wraps each file in a transaction).

### 4.3 Authentication

**Authentication → URL Configuration**

- Site URL: your production origin (same as `NEXT_PUBLIC_SITE_URL`).
- Redirect URLs: `http://localhost:3000/**` and `https://<your-domain>/**` (plus `https://*-<team>.vercel.app/**` for preview deployments).

**Authentication → Sign In / Providers → Email:** enable _Confirm email_.

**Authentication → Emails → Templates:** use `token_hash` links so they work when opened in a different browser or device:

| Template            | Link                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Confirm signup      | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/dashboard`         |
| Reset password      | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` |
| Change email        | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change`                  |
| Magic link (unused) | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink`                     |

Example body: `<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/dashboard">Confirm your email</a></p>`

**SMTP:** the built-in sender is rate-limited to a few emails per hour and meant for testing. Configure a custom SMTP provider (Resend, Postmark, SES, …) under _Authentication → Emails → SMTP Settings_ before inviting real users.

**Google (optional):** create an OAuth client in Google Cloud (authorised redirect URI = the callback URL shown in Supabase → Providers → Google), paste the client ID/secret into Supabase, then set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.

**Recommended:** enable leaked-password protection and CAPTCHA (Authentication → Attack Protection) on paid plans.

### 4.4 Storage and realtime

Migration 0008 creates everything; nothing has to be clicked. To verify:

- **Storage → Buckets** lists `receipts` (private), `avatars` (public) and `workspace-icons` (public).
- **Database → Publications → `supabase_realtime`** includes the `notifications` table.

---

## 5. GitHub and the database migration action

[.github/workflows/db-migrate.yml](.github/workflows/db-migrate.yml) is a **manually triggered** workflow called _Database migrations_. It applies `supabase/migrations/*.sql` to your Supabase database with `psql`:

- Each script runs in its own transaction.
- Each script is recorded in `supabase_migrations.schema_migrations`, the same history table the Supabase CLI uses.
- You can re-run any single script or a range of scripts.

### 5.1 Push the repository

```bash
git remote add origin https://github.com/<owner>/splitmate.git
git push -u origin main
```

### 5.2 Create a GitHub environment

1. Go to **Repository → Settings → Environments → New environment** and name it `production`. You can add others, e.g. `staging` for a second Supabase project.
2. Recommended: under **Deployment protection rules**, add **Required reviewers** so every run needs approval. Also limit **Deployment branches** to `main`.

### 5.3 Add the `SUPABASE_DB_URL` secret

1. In Supabase, click **Connect** (top bar) → **Connection string** → **Session pooler**, and copy the URI. It looks like:

   ```
   postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```

   Use the **Session pooler**, port 5432. The _Direct connection_ host `db.<ref>.supabase.co` is IPv6-only, and GitHub-hosted runners cannot reach it. The _Transaction pooler_ (port 6543) does not suit DDL scripts.

2. Replace `<db-password>` with the database password. You can reset it under Project Settings → Database. Percent-encode special characters, e.g. `@` → `%40`, `#` → `%23`, `/` → `%2F`.
3. In GitHub, go to **Settings → Environments → production → Environment secrets → Add secret**. Name it `SUPABASE_DB_URL` and paste the URI as the value.

The secret is masked in logs. Workflow inputs are passed via environment variables and validated, never interpolated into shell code, and the job has read-only repository permissions.

### 5.4 Run it

**Actions → Database migrations → Run workflow**, then fill in:

| Input         | Meaning                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `mode`        | `pending` (default), `all`, `single`, `range` or `baseline` (see below)                             |
| `from`        | Script number: `9`, `0009` or the full version `20261206000009`. Required for `single` and `range`. |
| `to`          | Last script for `range`/`baseline`, inclusive. Leave empty to use the latest.                       |
| `dry_run`     | Only list what would run; the database is not changed                                               |
| `environment` | GitHub environment that holds `SUPABASE_DB_URL` (default `production`)                              |

| Mode       | What it does                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `pending`  | Runs every script not yet recorded in the history table, in order. Use this for normal deployments. |
| `all`      | Runs every script, in order, whether recorded or not                                                |
| `single`   | Runs only the script given in `from`                                                                |
| `range`    | Runs `from` … `to` inclusive                                                                        |
| `baseline` | Records `from` … `to` as applied **without running them**                                           |

Common recipes:

| Situation                                                   | Inputs                                               |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| Brand-new, empty database                                   | `mode=pending`                                       |
| Scripts 1–13 were already applied by hand in the SQL Editor | Once: `mode=baseline`, `to=13`. Then: `mode=pending` |
| A new migration was merged                                  | `mode=pending`                                       |
| Re-apply only script 12                                     | `mode=single`, `from=12`                             |
| Re-apply scripts 11 to 13                                   | `mode=range`, `from=11`, `to=13`                     |
| See what would happen first                                 | any mode + `dry_run=true`                            |

### 5.5 What happens during a run

1. The workflow checks out the repository, installs `psql` if needed and fails early if the secret is missing.
2. It validates file names (`<14 digits>_<name>.sql`) and the inputs, and resolves the script list. `from` must be ≤ `to`.
3. It creates the history table if needed, except on a dry run.
4. It runs each script with `psql -v ON_ERROR_STOP=1 --single-transaction`. The script and its history row commit together.
5. **On the first failure, that script is rolled back and the run stops.** Scripts that already succeeded stay applied, and the error is shown as an annotation.
6. The **job summary** shows a table of every script with its result: applied, recorded, skipped or failed.

Only one run per environment executes at a time (a `concurrency` group), and runs time out after 30 minutes.

> Most scripts are **not idempotent**: they use `create table`, not `create table if not exists`. Re-running a script that already ran usually fails on its first statement. The transaction is rolled back, so nothing changes. Re-run a script only after you have dropped or reverted what it created. Use `baseline` to mark existing work as done.

---

## 6. Scripts and tests

| Command            | What it does                                                                  |
| ------------------ | ----------------------------------------------------------------------------- |
| `npm run dev`      | Development server                                                            |
| `npm run build`    | Production build                                                              |
| `npm run start`    | Serve the production build                                                    |
| `npm run check`    | Route typegen + `tsc` + ESLint + all Vitest suites                            |
| `npm run test`     | Unit, DB (PGlite: migrations, RLS, RPCs, index usage) and export tests        |
| `npm run test:e2e` | Playwright (desktop + 390 px) against `next start` on port 3100 – build first |
| `npm run db:types` | Regenerate `src/types/database.ts` from the migrations                        |
| `npm run format`   | Prettier                                                                      |

DB tests run the real migrations in an in-memory Postgres (PGlite) with a small Supabase shim – no Docker needed. Playwright uses the installed Microsoft Edge (`channel: 'msedge'`); on machines without Edge run `npx playwright install chromium` and change the channel. Signed-in E2E specs are skipped unless `E2E_EMAIL` / `E2E_PASSWORD` point to a confirmed test account.

---

## 7. Deploying to Vercel

1. Push the repository to GitHub/GitLab/Bitbucket and **Import** it in Vercel (framework preset: Next.js; defaults for build and output).
2. Add the environment variables from section 3.3 for _Production_, and for _Preview_ if you use previews. Set `NEXT_PUBLIC_SITE_URL` to the production domain.
3. Run the _Database migrations_ action (section 5), then deploy. Add the production and preview URLs to Supabase's redirect URLs (section 4.3).
4. Optional: add a custom domain, then update `NEXT_PUBLIC_SITE_URL` and the Supabase Site URL and redeploy (`NEXT_PUBLIC_*` values are inlined at build time).
5. Check the link preview with a debugger such as `https://www.opengraph.xyz/` or by pasting a `/join/CODE` link into WhatsApp/Slack.

The PDF export route runs on the Node.js runtime and ships its fonts via `outputFileTracingIncludes`; no extra configuration is needed.

---

## 8. Production checklist

- [ ] All 16 migrations applied (Actions → _Database migrations_ → `pending` reports "0 script(s) processed"); `npm run db:types` output committed.
- [ ] GitHub environment `production` has `SUPABASE_DB_URL` (Session pooler) and required reviewers.
- [ ] `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL` set in Vercel.
- [ ] Supabase Site URL + redirect URLs include the production domain.
- [ ] Email templates use `/auth/confirm?token_hash=…`; custom SMTP configured; sign-up → confirm → sign-in and password reset tested end to end.
- [ ] Google provider configured (if enabled) and tested.
- [ ] Realtime: a notification created in one browser appears live in another.
- [ ] Storage: receipt, avatar and workspace-icon uploads work; `receipts` is private (signed URLs), `avatars` / `workspace-icons` are public-read with owner-only writes.
- [ ] `npm run check`, `npm run build` and `npm run test:e2e` (with `E2E_EMAIL`/`E2E_PASSWORD`) pass.
- [ ] Response headers on the live site include CSP, HSTS, `X-Frame-Options: DENY` (e.g. `curl -I https://<domain>/login`).
- [ ] Link preview shows the SplitMate card for `/` and for a `/join/CODE` link.
- [ ] PWA installs on Android (Chrome) and iOS (Safari → Share → Add to Home Screen); offline page appears without a connection.
- [ ] Supabase: Point-in-time recovery / backups enabled on the plan; leaked-password protection on.

---

## 9. Troubleshooting

| Symptom                                                                                | Cause and fix                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App fails to start with _Invalid environment configuration_                            | A required variable is missing or malformed in `.env.local` (or in Vercel). The message lists which one.                                                                                                                             |
| `SELF_SIGNED_CERT_IN_CHAIN` during `npm install`, or "Something went wrong" on sign-in | A corporate proxy is inspecting TLS, so Node can't reach npm or Supabase. Run `npm config set "node-options=--use-system-ca" --location=user`; for plain `node`/`npx`, set `NODE_OPTIONS=--use-system-ca`. Never disable SSL checks. |
| Pages take several seconds to open locally                                             | `next dev` compiles on demand. Use `npm run build && npm run start` to see real performance.                                                                                                                                         |
| Confirmation or reset link says it is invalid or expired                               | The email template doesn't use `/auth/confirm?token_hash=…`, the link was already used, or the domain is missing from the Supabase redirect URLs (section 4.3).                                                                      |
| Auth emails don't arrive                                                               | The built-in Supabase sender allows only a few emails per hour. Configure custom SMTP (section 4.3).                                                                                                                                 |
| Link preview shows `localhost` or no image                                             | `NEXT_PUBLIC_SITE_URL` is unset or wrong at build time. Fix it in Vercel and redeploy. WhatsApp and Slack cache previews, so test with a new URL, e.g. add `?v=2`.                                                                   |
| Notifications only appear after a refresh                                              | `notifications` is missing from the `supabase_realtime` publication (section 4.4), or a network or proxy is blocking WebSockets.                                                                                                     |
| The UI looks out of date after a deployment                                            | An old service worker is still active. Close all tabs of the app, or use DevTools → Application → Service workers → Update.                                                                                                          |
| Migration action: _Secret SUPABASE_DB_URL is not set for environment '…'_              | The secret is missing from the GitHub **environment** you selected; repository-level secrets with that name are also accepted. Check the `environment` input.                                                                        |
| Migration action: `connection timed out` / `Network is unreachable`                    | The secret uses the IPv6-only direct host. Use the **Session pooler** URI (section 5.3).                                                                                                                                             |
| Migration action: `password authentication failed`                                     | The password is wrong or not percent-encoded, or the user name lacks the `.<project-ref>` suffix that the pooler needs.                                                                                                              |
| Migration action: `relation … already exists`                                          | The script was already applied by hand. Run `baseline` for those scripts, then `pending`.                                                                                                                                            |
| `npm run check` fails on the database-types test                                       | The migrations changed. Run `npm run db:types` and commit `src/types/database.ts`.                                                                                                                                                   |
| Playwright: `Chromium distribution 'msedge' is not found`                              | Install Edge, or run `npx playwright install chromium` and remove `channel: 'msedge'` from `playwright.config.ts`.                                                                                                                   |

---

## 10. Further documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) covers the decisions (D1–D8), full schema, RPC list, RLS matrix, split, balance and budget algorithms, folder structure and per-phase implementation notes.
- [docs/CHECKLIST.md](docs/CHECKLIST.md) tracks phase-by-phase progress. `[x]` means implemented and tested.
- [AGENTS.md](AGENTS.md) holds conventions for AI coding agents working in this repository.
