-- SplitMate 0004 · payment methods, categories, expenses, splits, receipts

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  icon text not null default 'wallet' check (char_length(icon) <= 40),
  is_system boolean not null default false,
  sort_order smallint not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_system_scope check (is_system = (workspace_id is null))
);
create unique index payment_methods_name_key
  on public.payment_methods (workspace_id, lower(name)) nulls not distinct;

insert into public.payment_methods (name, icon, is_system, sort_order) values
  ('Cash', 'banknote', true, 1),
  ('UPI', 'smartphone', true, 2),
  ('Credit Card', 'credit-card', true, 3),
  ('Debit Card', 'credit-card', true, 4),
  ('Bank Transfer', 'landmark', true, 5),
  ('Wallet', 'wallet', true, 6),
  ('Other', 'circle-ellipsis', true, 7);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  icon text not null default 'tag' check (char_length(icon) <= 40),
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_default boolean not null default false,
  sort_order smallint not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_categories_workspace_id_id_key unique (workspace_id, id)
);
create unique index expense_categories_name_key on public.expense_categories (workspace_id, lower(name));

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (char_length(description) <= 1000),
  notes text check (char_length(notes) <= 2000),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  category_id uuid not null,
  payment_method_id uuid references public.payment_methods (id),
  expense_date date not null check (expense_date between date '2000-01-01' and date '2100-12-31'),
  paid_by_participant_id uuid not null,
  split_method public.split_method not null,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  search tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(notes, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_workspace_id_id_key unique (workspace_id, id),
  constraint expenses_category_fkey
    foreign key (workspace_id, category_id) references public.expense_categories (workspace_id, id),
  constraint expenses_paid_by_fkey
    foreign key (workspace_id, paid_by_participant_id) references public.participants (workspace_id, id)
);
create index expenses_workspace_date_idx
  on public.expenses (workspace_id, expense_date desc, created_at desc) where deleted_at is null;
create index expenses_workspace_category_idx on public.expenses (workspace_id, category_id);
create index expenses_paid_by_idx on public.expenses (paid_by_participant_id);
create index expenses_created_by_idx on public.expenses (created_by);
create index expenses_payment_method_idx on public.expenses (payment_method_id);
create index expenses_search_idx on public.expenses using gin (search);

create table public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null,
  workspace_id uuid not null,
  participant_id uuid not null,
  position smallint not null check (position >= 0),
  share_minor bigint not null check (share_minor >= 0),
  input_exact_minor bigint check (input_exact_minor >= 0),
  input_percent_bp integer check (input_percent_bp between 0 and 10000),
  input_shares numeric(12, 2) check (input_shares > 0),
  input_adjustment_minor bigint,
  created_at timestamptz not null default now(),
  constraint expense_splits_expense_participant_key unique (expense_id, participant_id),
  constraint expense_splits_expense_fkey
    foreign key (workspace_id, expense_id) references public.expenses (workspace_id, id) on delete cascade,
  constraint expense_splits_participant_fkey
    foreign key (workspace_id, participant_id) references public.participants (workspace_id, id)
);
create index expense_splits_participant_idx on public.expense_splits (participant_id);
create index expense_splits_workspace_idx on public.expense_splits (workspace_id);

create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null,
  workspace_id uuid not null,
  storage_path text not null check (storage_path like workspace_id::text || '/' || expense_id::text || '/%'),
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint receipts_storage_path_key unique (storage_path),
  constraint receipts_expense_fkey
    foreign key (workspace_id, expense_id) references public.expenses (workspace_id, id) on delete cascade
);
create index receipts_expense_idx on public.receipts (expense_id);
create index receipts_workspace_idx on public.receipts (workspace_id);
create index receipts_uploaded_by_idx on public.receipts (uploaded_by);

create trigger payment_methods_set_updated_at before update on public.payment_methods
  for each row execute function private.set_updated_at();
create trigger expense_categories_set_updated_at before update on public.expense_categories
  for each row execute function private.set_updated_at();
create trigger expenses_set_updated_at before update on public.expenses
  for each row execute function private.set_updated_at();

create trigger expenses_set_created_by before insert on public.expenses
  for each row execute function private.set_actor('created_by');
create trigger receipts_set_uploaded_by before insert on public.receipts
  for each row execute function private.set_actor('uploaded_by');

-- A custom payment method must belong to the same workspace as the row using it.
create function private.check_payment_method()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method_id is not null and not exists (
    select 1 from public.payment_methods pm
     where pm.id = new.payment_method_id
       and (pm.workspace_id is null or pm.workspace_id = new.workspace_id)
  ) then
    raise exception 'Payment method does not belong to this workspace' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger expenses_check_payment_method
  before insert or update of payment_method_id, workspace_id on public.expenses
  for each row execute function private.check_payment_method();

-- Invariant: Σ expense_splits.share_minor = expenses.amount_minor (checked at commit).
create function private.check_expense_split_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense_id uuid;
  v_amount bigint;
  v_sum bigint;
  v_count integer;
begin
  if tg_table_name = 'expenses' then
    v_expense_id := new.id;
  elsif tg_op = 'DELETE' then
    v_expense_id := old.expense_id;
  else
    v_expense_id := new.expense_id;
  end if;

  select e.amount_minor into v_amount from public.expenses e where e.id = v_expense_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(s.share_minor), 0), count(*)
    into v_sum, v_count
    from public.expense_splits s
   where s.expense_id = v_expense_id;

  if v_count = 0 then
    raise exception 'Expense must be split between at least one participant' using errcode = '23514';
  end if;
  if v_sum <> v_amount then
    raise exception 'Split total (%) does not equal the expense amount (%)', v_sum, v_amount using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger expense_splits_total_check
  after insert or update or delete on public.expense_splits
  deferrable initially deferred
  for each row execute function private.check_expense_split_total();

create constraint trigger expenses_split_total_check
  after insert or update of amount_minor on public.expenses
  deferrable initially deferred
  for each row execute function private.check_expense_split_total();

create function private.seed_workspace_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.expense_categories (workspace_id, name, icon, color, is_default, sort_order) values
    (new.id, 'Food & Dining', 'utensils', '#f97316', true, 1),
    (new.id, 'Groceries', 'shopping-basket', '#22c55e', true, 2),
    (new.id, 'Transport', 'car', '#3b82f6', true, 3),
    (new.id, 'Fuel', 'fuel', '#0ea5e9', true, 4),
    (new.id, 'Travel', 'plane', '#6366f1', true, 5),
    (new.id, 'Accommodation', 'bed', '#8b5cf6', true, 6),
    (new.id, 'Rent', 'home', '#a855f7', true, 7),
    (new.id, 'Utilities', 'zap', '#eab308', true, 8),
    (new.id, 'Shopping', 'shopping-bag', '#ec4899', true, 9),
    (new.id, 'Entertainment', 'clapperboard', '#f43f5e', true, 10),
    (new.id, 'Health', 'heart-pulse', '#ef4444', true, 11),
    (new.id, 'Education', 'graduation-cap', '#14b8a6', true, 12),
    (new.id, 'Personal Care', 'sparkles', '#d946ef', true, 13),
    (new.id, 'Gifts', 'gift', '#f59e0b', true, 14),
    (new.id, 'Other', 'tag', '#64748b', true, 15);
  return new;
end;
$$;

create trigger workspaces_seed_categories after insert on public.workspaces
  for each row execute function private.seed_workspace_categories();
