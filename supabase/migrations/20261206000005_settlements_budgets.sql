-- SplitMate 0005 · settlements and budgets

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  from_participant_id uuid not null,
  to_participant_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  settled_on date not null check (settled_on between date '2000-01-01' and date '2100-12-31'),
  payment_method_id uuid references public.payment_methods (id),
  notes text check (char_length(notes) <= 500),
  recorded_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlements_distinct_parties check (from_participant_id <> to_participant_id),
  constraint settlements_from_fkey
    foreign key (workspace_id, from_participant_id) references public.participants (workspace_id, id),
  constraint settlements_to_fkey
    foreign key (workspace_id, to_participant_id) references public.participants (workspace_id, id)
);
create index settlements_workspace_date_idx
  on public.settlements (workspace_id, settled_on desc, created_at desc) where deleted_at is null;
create index settlements_from_idx on public.settlements (from_participant_id);
create index settlements_to_idx on public.settlements (to_participant_id);
create index settlements_recorded_by_idx on public.settlements (recorded_by);
create index settlements_payment_method_idx on public.settlements (payment_method_id);

create trigger settlements_set_updated_at before update on public.settlements
  for each row execute function private.set_updated_at();
create trigger settlements_set_recorded_by before insert on public.settlements
  for each row execute function private.set_actor('recorded_by');
create trigger settlements_check_payment_method
  before insert or update of payment_method_id, workspace_id on public.settlements
  for each row execute function private.check_payment_method();

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  scope public.budget_scope not null,
  -- Workspace budgets: the workspace. Personal budgets: optional limit to one workspace.
  workspace_id uuid references public.workspaces (id) on delete cascade,
  owner_user_id uuid references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  period public.budget_period not null,
  start_date date not null check (start_date between date '2000-01-01' and date '2100-12-31'),
  end_date date,
  is_recurring boolean not null default true,
  alert_thresholds smallint[] not null default '{50,75,90,100}',
  notify boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budgets_workspace_id_id_key unique (workspace_id, id),
  constraint budgets_scope_owner check (
    (scope = 'workspace' and workspace_id is not null and owner_user_id is null)
    or (scope = 'personal' and owner_user_id is not null)
  ),
  constraint budgets_custom_period check (
    (period = 'custom' and end_date is not null and end_date >= start_date and not is_recurring)
    or (period <> 'custom' and end_date is null)
  ),
  constraint budgets_alert_thresholds check (
    cardinality(alert_thresholds) between 1 and 10
    and 1 <= all (alert_thresholds)
    and 100 >= all (alert_thresholds)
  )
);
create index budgets_workspace_idx on public.budgets (workspace_id) where archived_at is null;
create index budgets_owner_idx on public.budgets (owner_user_id) where archived_at is null;
create index budgets_created_by_idx on public.budgets (created_by);

create trigger budgets_set_updated_at before update on public.budgets
  for each row execute function private.set_updated_at();
create trigger budgets_set_created_by before insert on public.budgets
  for each row execute function private.set_actor('created_by');

-- Category filter. Composite FKs force budget and category into the same workspace.
-- No rows = all categories.
create table public.budget_categories (
  budget_id uuid not null,
  workspace_id uuid not null,
  category_id uuid not null,
  primary key (budget_id, category_id),
  constraint budget_categories_budget_fkey
    foreign key (workspace_id, budget_id) references public.budgets (workspace_id, id) on delete cascade,
  constraint budget_categories_category_fkey
    foreign key (workspace_id, category_id) references public.expense_categories (workspace_id, id) on delete cascade
);
create index budget_categories_category_idx on public.budget_categories (category_id);
create index budget_categories_workspace_budget_idx on public.budget_categories (workspace_id, budget_id);

-- One alert per budget, period and level (level 101 = exceeded).
create table public.budget_alerts (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references public.budgets (id) on delete cascade,
  period_start date not null,
  level smallint not null check (level between 1 and 101),
  spent_minor bigint not null check (spent_minor >= 0),
  triggered_at timestamptz not null default now(),
  constraint budget_alerts_once unique (budget_id, period_start, level)
);
