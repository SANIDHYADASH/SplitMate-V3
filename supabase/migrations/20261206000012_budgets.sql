-- SplitMate 0012 · budgets: CRUD, period windows, progress, history and threshold alerts
--
-- Attribution (ARCHITECTURE §6):
--   workspace budget → full amount of non-deleted expenses in the workspace, in the window, in the categories
--   personal budget  → the owner's own split shares (optionally limited to one workspace + categories)
--   settlements never count.
-- Windows: recurring budgets use calendar weeks (Monday start), months or years; the first window starts on
-- start_date. Non-recurring budgets cover one period from start_date; custom budgets cover start..end.
-- All RPCs are SECURITY DEFINER with search_path = '' and check access themselves.

-- ───────────────────────── private helpers ─────────────────────────

create function private.budget_window(
  p_period public.budget_period,
  p_recurring boolean,
  p_start date,
  p_end date,
  p_as_of date
)
returns table (period_start date, period_end date)
language sql
immutable
set search_path = ''
as $$
  select
    case
      when p_period = 'custom' or not p_recurring then p_start
      else greatest(p_start, date_trunc(u.unit, greatest(p_as_of, p_start)::timestamp)::date)
    end,
    case
      when p_period = 'custom' then p_end
      when not p_recurring then (p_start::timestamp + u.step - interval '1 day')::date
      else (date_trunc(u.unit, greatest(p_as_of, p_start)::timestamp) + u.step - interval '1 day')::date
    end
  from (
    select
      case p_period when 'weekly' then 'week' when 'monthly' then 'month' else 'year' end as unit,
      case p_period
        when 'weekly' then interval '1 week'
        when 'monthly' then interval '1 month'
        else interval '1 year'
      end as step
  ) u;
$$;

-- Expenses (workspace budgets: full amount) or own split shares (personal budgets) counted by a budget
-- between two dates (inclusive). Single source of the attribution rule.
create function private.budget_items(p_budget_id uuid, p_from date, p_to date)
returns table (expense_id uuid, category_id uuid, amount_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select bu.*,
           exists (select 1 from public.budget_categories bc where bc.budget_id = bu.id) as filtered
      from public.budgets bu
     where bu.id = p_budget_id
  )
  select e.id, e.category_id, e.amount_minor
    from b
    join public.expenses e on e.workspace_id = b.workspace_id
   where b.scope = 'workspace'
     and e.deleted_at is null
     and e.expense_date between p_from and p_to
     and (not b.filtered or e.category_id in (
           select bc.category_id from public.budget_categories bc where bc.budget_id = b.id))
  union all
  select e.id, e.category_id, s.share_minor
    from b
    join public.participants p on p.user_id = b.owner_user_id
    join public.expense_splits s on s.participant_id = p.id
    join public.expenses e on e.id = s.expense_id
   where b.scope = 'personal'
     and (b.workspace_id is null or e.workspace_id = b.workspace_id)
     and s.share_minor > 0
     and e.deleted_at is null
     and e.expense_date between p_from and p_to
     and (not b.filtered or e.category_id in (
           select bc.category_id from public.budget_categories bc where bc.budget_id = b.id));
$$;

create function private.budget_spent(p_budget_id uuid, p_from date, p_to date)
returns table (spent_minor bigint, tx_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(i.amount_minor), 0)::bigint, count(*)::integer
    from private.budget_items(p_budget_id, p_from, p_to) i;
$$;

create function private.user_today(p_user_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select p.time_zone from public.profiles p where p.id = p_user_id), 'UTC'))::date;
$$;

create function private.can_view_budget(p_budget public.budgets)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_budget.scope
    when 'workspace' then private.is_member(p_budget.workspace_id)
    else p_budget.owner_user_id = auth.uid()
  end;
$$;

-- "₹1,234.50": workspace currency, or the owner's preferred currency for cross-workspace personal budgets.
create function private.format_budget_minor(p_budget public.budgets, p_minor bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_budget.workspace_id is not null then private.format_minor(p_budget.workspace_id, p_minor)
    else (
      select coalesce(c.symbol, pr.preferred_currency || ' ')
             || to_char(p_minor::numeric / 100, 'FM999,999,999,990.00')
        from public.profiles pr
        left join public.currencies c on c.code = pr.preferred_currency
       where pr.id = p_budget.owner_user_id
    )
  end;
$$;

create function private.jsonb_bool(p_object jsonb, p_key text, p_default boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  case jsonb_typeof(p_object -> p_key)
    when 'boolean' then return (p_object ->> p_key)::boolean;
    when 'null' then return p_default;
    else
      if p_object -> p_key is null then
        return p_default;
      end if;
      raise exception 'Invalid value for %.', p_key using errcode = 'P0001';
  end case;
end;
$$;

-- Records newly crossed alert levels for the window containing p_today and notifies the budget's audience
-- once (highest new level only). p_must_include: skip unless that date falls in the current window.
create function private.evaluate_budget(p_budget_id uuid, p_today date, p_must_include date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.budgets;
  v_from date;
  v_to date;
  v_spent bigint;
  v_level smallint;
  v_audience uuid[];
  v_link text;
begin
  select * into v_b from public.budgets b where b.id = p_budget_id;
  if not found or v_b.archived_at is not null then
    return;
  end if;
  select w.period_start, w.period_end into v_from, v_to
    from private.budget_window(v_b.period, v_b.is_recurring, v_b.start_date, v_b.end_date, p_today) w;
  if p_today not between v_from and v_to
     or (p_must_include is not null and p_must_include not between v_from and v_to) then
    return;
  end if;

  select s.spent_minor into v_spent from private.budget_spent(v_b.id, v_from, v_to) s;

  with levels as (
    select t.level::smallint as level
      from unnest(v_b.alert_thresholds) as t(level)
     where v_spent * 100 >= t.level::bigint * v_b.amount_minor
    union
    select 101::smallint where v_spent > v_b.amount_minor
  ),
  inserted as (
    insert into public.budget_alerts (budget_id, period_start, level, spent_minor)
    select v_b.id, v_from, l.level, v_spent from levels l
    on conflict (budget_id, period_start, level) do nothing
    returning level
  )
  select max(i.level) into v_level from inserted i;

  if v_level is null or not v_b.notify then
    return;
  end if;

  if v_b.scope = 'workspace' then
    select coalesce(array_agg(m.user_id), '{}') into v_audience
      from public.workspace_members m
     where m.workspace_id = v_b.workspace_id and m.status = 'active';
    v_link := '/w/' || v_b.workspace_id || '/budgets/' || v_b.id;
  else
    v_audience := array[v_b.owner_user_id];
    v_link := '/budgets/' || v_b.id;
  end if;

  perform private.notify(
    v_audience,
    v_b.workspace_id,
    case when v_level = 101 then 'budget_exceeded' else 'budget_threshold' end::public.notification_type,
    case
      when v_level = 101 then 'Budget exceeded: ' || v_b.name
      when v_level = 100 then 'Budget fully used: ' || v_b.name
      else 'Budget ' || v_level || '% used: ' || v_b.name
    end,
    'Spent ' || private.format_budget_minor(v_b, v_spent) || ' of ' || private.format_budget_minor(v_b, v_b.amount_minor)
      || ' (' || to_char(v_from, 'DD Mon') || ' – ' || to_char(v_to, 'DD Mon YYYY') || ').',
    v_link,
    jsonb_build_object('budget_id', v_b.id, 'level', v_level, 'period_start', v_from)
  );
end;
$$;

-- After an expense is created, edited or restored (deferred to commit so the splits are final), evaluate
-- the budgets it can count towards.
create function private.expense_budget_alerts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b record;
begin
  for v_b in
    select b.id, b.scope, b.owner_user_id
      from public.budgets b
     where b.archived_at is null
       and (
         (b.scope = 'workspace' and b.workspace_id = new.workspace_id)
         or (
           b.scope = 'personal'
           and (b.workspace_id is null or b.workspace_id = new.workspace_id)
           and b.owner_user_id in (
             select p.user_id
               from public.expense_splits s
               join public.participants p on p.id = s.participant_id
              where s.expense_id = new.id and p.user_id is not null
           )
         )
       )
  loop
    perform private.evaluate_budget(
      v_b.id,
      private.user_today(case when v_b.scope = 'personal' then v_b.owner_user_id else auth.uid() end),
      new.expense_date
    );
  end loop;
  return null;
end;
$$;

create constraint trigger expenses_budget_alerts
  after insert or update on public.expenses
  deferrable initially deferred
  for each row
  when (new.deleted_at is null)
  execute function private.expense_budget_alerts();

-- Validates the payload and writes the budget + category filter. p_budget_id null → create.
-- Scope, workspace and owner are fixed by the caller (immutable after creation).
create function private.save_budget(
  p_budget_id uuid,
  p_scope public.budget_scope,
  p_workspace_id uuid,
  p_owner uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_description text;
  v_amount bigint;
  v_period public.budget_period;
  v_start date;
  v_end date;
  v_recurring boolean;
  v_thresholds smallint[];
  v_notify boolean;
  v_cats uuid[] := '{}';
  v_text text;
  v_arr jsonb;
  v_id uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid budget.' using errcode = 'P0001';
  end if;

  v_name := btrim(coalesce(p_payload ->> 'name', ''));
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Enter a budget name (up to 80 characters).' using errcode = 'P0001';
  end if;

  v_description := nullif(btrim(coalesce(p_payload ->> 'description', '')), '');
  if char_length(v_description) > 500 then
    raise exception 'Description must be at most 500 characters.' using errcode = 'P0001';
  end if;

  v_amount := private.jsonb_int(p_payload, 'amount_minor');
  if v_amount is null or v_amount < 1 then
    raise exception 'Enter a budget amount greater than zero.' using errcode = 'P0001';
  end if;

  v_text := p_payload ->> 'period';
  if v_text is null or v_text not in ('weekly', 'monthly', 'yearly', 'custom') then
    raise exception 'Choose a budget period.' using errcode = 'P0001';
  end if;
  v_period := v_text::public.budget_period;

  v_text := p_payload ->> 'start_date';
  if v_text is null or v_text !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Enter a valid start date.' using errcode = 'P0001';
  end if;
  begin
    v_start := v_text::date;
  exception when others then
    raise exception 'Enter a valid start date.' using errcode = 'P0001';
  end;
  if v_start not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'Choose a start date between 2000 and 2100.' using errcode = 'P0001';
  end if;

  if v_period = 'custom' then
    v_text := p_payload ->> 'end_date';
    if v_text is null or v_text !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Enter a valid end date.' using errcode = 'P0001';
    end if;
    begin
      v_end := v_text::date;
    exception when others then
      raise exception 'Enter a valid end date.' using errcode = 'P0001';
    end;
    if v_end not between v_start and date '2100-12-31' then
      raise exception 'The end date must be on or after the start date (and before 2101).' using errcode = 'P0001';
    end if;
    v_recurring := false;
  else
    v_end := null;
    v_recurring := private.jsonb_bool(p_payload, 'is_recurring', true);
  end if;

  v_arr := p_payload -> 'alert_thresholds';
  if v_arr is null or jsonb_typeof(v_arr) = 'null' then
    v_thresholds := '{50,75,90,100}';
  else
    if jsonb_typeof(v_arr) <> 'array' or exists (
      select 1 from jsonb_array_elements(v_arr) x
       where jsonb_typeof(x) <> 'number'
          or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)
          or (x #>> '{}')::numeric not between 1 and 100
    ) then
      raise exception 'Alert thresholds must be whole percentages between 1 and 100.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(t.level order by t.level), '{}') into v_thresholds
      from (select distinct (x #>> '{}')::numeric::smallint as level from jsonb_array_elements(v_arr) x) t;
    if cardinality(v_thresholds) not between 1 and 10 then
      raise exception 'Choose between 1 and 10 alert thresholds.' using errcode = 'P0001';
    end if;
  end if;

  v_notify := private.jsonb_bool(p_payload, 'notify', true);

  v_arr := p_payload -> 'category_ids';
  if v_arr is not null and jsonb_typeof(v_arr) <> 'null' then
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 50 or exists (
      select 1 from jsonb_array_elements(v_arr) x
       where jsonb_typeof(x) <> 'string' or private.try_uuid(x #>> '{}') is null
    ) then
      raise exception 'Choose valid categories.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(distinct (x #>> '{}')::uuid), '{}') into v_cats from jsonb_array_elements(v_arr) x;
  end if;
  if cardinality(v_cats) > 0 then
    if p_workspace_id is null then
      raise exception 'Categories can only be chosen for budgets limited to one workspace.' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from unnest(v_cats) as c(id)
       where not exists (
         select 1 from public.expense_categories ec
          where ec.id = c.id
            and ec.workspace_id = p_workspace_id
            and (ec.archived_at is null or exists (
                  select 1 from public.budget_categories bc
                   where bc.budget_id = p_budget_id and bc.category_id = ec.id))
       )
    ) then
      raise exception 'Choose valid categories (archived categories cannot be added).' using errcode = 'P0001';
    end if;
  end if;

  if p_budget_id is null then
    insert into public.budgets (
      scope, workspace_id, owner_user_id, name, description, amount_minor, period,
      start_date, end_date, is_recurring, alert_thresholds, notify
    ) values (
      p_scope, p_workspace_id, case when p_scope = 'personal' then p_owner end, v_name, v_description, v_amount,
      v_period, v_start, v_end, v_recurring, v_thresholds, v_notify
    )
    returning id into v_id;
  else
    v_id := p_budget_id;
    update public.budgets b
       set name = v_name,
           description = v_description,
           amount_minor = v_amount,
           period = v_period,
           start_date = v_start,
           end_date = v_end,
           is_recurring = v_recurring,
           alert_thresholds = v_thresholds,
           notify = v_notify
     where b.id = v_id;
    delete from public.budget_categories bc
     where bc.budget_id = v_id and not (bc.category_id = any(v_cats));
  end if;

  insert into public.budget_categories (budget_id, workspace_id, category_id)
  select v_id, p_workspace_id, c.id from unnest(v_cats) as c(id)
  on conflict (budget_id, category_id) do nothing;

  return v_id;
end;
$$;

-- Workspace budgets: manage_budgets. Personal budgets: the owner. Locks the row.
create function private.require_budget_editor(p_budget_id uuid)
returns public.budgets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.budgets;
begin
  select * into v_b from public.budgets b where b.id = p_budget_id for update;
  if not found or not private.can_view_budget(v_b) then
    raise exception 'Budget not found.' using errcode = 'P0001';
  end if;
  if v_b.scope = 'workspace' then
    perform private.require_permission(v_b.workspace_id, 'manage_budgets');
  end if;
  return v_b;
end;
$$;

-- ───────────────────────── public RPCs ─────────────────────────

create function public.create_budget(p_budget jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_scope text;
  v_ws uuid;
  v_id uuid;
begin
  if p_budget is null or jsonb_typeof(p_budget) <> 'object' then
    raise exception 'Invalid budget.' using errcode = 'P0001';
  end if;
  v_scope := p_budget ->> 'scope';
  if v_scope is null or v_scope not in ('workspace', 'personal') then
    raise exception 'Choose a budget type.' using errcode = 'P0001';
  end if;
  v_ws := private.try_uuid(nullif(p_budget ->> 'workspace_id', ''));
  if nullif(p_budget ->> 'workspace_id', '') is not null and v_ws is null then
    raise exception 'Choose a valid workspace.' using errcode = 'P0001';
  end if;

  if v_scope = 'workspace' then
    if v_ws is null then
      raise exception 'Choose a workspace.' using errcode = 'P0001';
    end if;
    perform private.require_permission(v_ws, 'manage_budgets');
  elsif v_ws is not null then
    perform private.require_permission(v_ws, 'member');
  end if;

  v_id := private.save_budget(null, v_scope::public.budget_scope, v_ws, v_uid, p_budget);
  perform private.evaluate_budget(v_id, private.user_today(v_uid));
  return v_id;
end;
$$;

create function public.update_budget(
  p_budget_id uuid,
  p_budget jsonb,
  p_expected_updated_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_b public.budgets;
begin
  v_b := private.require_budget_editor(p_budget_id);
  if v_b.archived_at is not null then
    raise exception 'This budget is archived. Restore it before editing.' using errcode = 'P0001';
  end if;
  if p_expected_updated_at is not null and v_b.updated_at <> p_expected_updated_at then
    raise exception 'Someone else changed this budget while you were editing. Reload to see the latest version.'
      using errcode = 'P0001';
  end if;
  perform private.save_budget(p_budget_id, v_b.scope, v_b.workspace_id, v_b.owner_user_id, p_budget);
  perform private.evaluate_budget(p_budget_id, private.user_today(v_uid));
end;
$$;

create function public.archive_budget(p_budget_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.budgets;
begin
  perform private.require_uid();
  v_b := private.require_budget_editor(p_budget_id);
  if v_b.archived_at is not null then
    raise exception 'This budget is already archived.' using errcode = 'P0001';
  end if;
  update public.budgets b set archived_at = now() where b.id = p_budget_id;
end;
$$;

create function public.restore_budget(p_budget_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_b public.budgets;
begin
  v_b := private.require_budget_editor(p_budget_id);
  if v_b.archived_at is null then
    raise exception 'This budget is not archived.' using errcode = 'P0001';
  end if;
  update public.budgets b set archived_at = null where b.id = p_budget_id;
  perform private.evaluate_budget(p_budget_id, private.user_today(v_uid));
end;
$$;

create function public.delete_budget(p_budget_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_uid();
  perform private.require_budget_editor(p_budget_id);
  delete from public.budgets b where b.id = p_budget_id;
end;
$$;

-- Budgets visible to the caller with progress for the window containing p_as_of.
-- p_workspace_id: workspace budgets of that workspace plus the caller's personal budgets limited to it.
-- p_budget_id: a single budget (archived included).
create function public.list_budgets(
  p_workspace_id uuid default null,
  p_as_of date default null,
  p_include_archived boolean default false,
  p_budget_id uuid default null
)
returns table (
  id uuid,
  scope public.budget_scope,
  workspace_id uuid,
  owner_user_id uuid,
  name text,
  description text,
  amount_minor bigint,
  period public.budget_period,
  start_date date,
  end_date date,
  is_recurring boolean,
  alert_thresholds smallint[],
  notify boolean,
  archived_at timestamptz,
  updated_at timestamptz,
  category_ids uuid[],
  period_start date,
  period_end date,
  spent_minor bigint,
  tx_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.scope, b.workspace_id, b.owner_user_id, b.name, b.description, b.amount_minor, b.period,
         b.start_date, b.end_date, b.is_recurring, b.alert_thresholds, b.notify, b.archived_at, b.updated_at,
         coalesce((select array_agg(bc.category_id order by bc.category_id)
                     from public.budget_categories bc where bc.budget_id = b.id), '{}'),
         w.period_start, w.period_end, s.spent_minor, s.tx_count
    from public.budgets b
   cross join lateral private.budget_window(
           b.period, b.is_recurring, b.start_date, b.end_date,
           coalesce(p_as_of, private.user_today(auth.uid()))) w
   cross join lateral private.budget_spent(b.id, w.period_start, w.period_end) s
   where auth.uid() is not null
     and private.can_view_budget(b)
     and (p_workspace_id is null or b.workspace_id = p_workspace_id)
     and (p_budget_id is null or b.id = p_budget_id)
     and (p_include_archived or p_budget_id is not null or b.archived_at is null)
   order by b.archived_at nulls first, lower(b.name), b.id;
$$;

-- Planned vs actual for the last p_periods windows up to the one containing p_as_of (newest first).
-- Non-recurring and custom budgets have a single window.
create function public.budget_history(p_budget_id uuid, p_as_of date default null, p_periods integer default 6)
returns table (period_start date, period_end date, amount_minor bigint, spent_minor bigint, tx_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.budgets;
  v_as_of date;
  v_step interval;
  v_unit text;
begin
  perform private.require_uid();
  select * into v_b from public.budgets b where b.id = p_budget_id;
  if not found or not private.can_view_budget(v_b) then
    raise exception 'Budget not found.' using errcode = 'P0001';
  end if;
  v_as_of := greatest(coalesce(p_as_of, private.user_today(auth.uid())), v_b.start_date);
  v_unit := case v_b.period when 'weekly' then 'week' when 'monthly' then 'month' else 'year' end;
  v_step := case v_b.period
    when 'weekly' then interval '1 week'
    when 'monthly' then interval '1 month'
    else interval '1 year'
  end;

  return query
  select distinct w.period_start, w.period_end, v_b.amount_minor, s.spent_minor, s.tx_count
    from generate_series(0, least(greatest(coalesce(p_periods, 6), 1), 24) - 1) as k
   cross join lateral private.budget_window(
           v_b.period, v_b.is_recurring, v_b.start_date, v_b.end_date,
           case
             when v_b.period = 'custom' or not v_b.is_recurring then v_b.start_date
             else (date_trunc(v_unit, v_as_of::timestamp) - k * v_step)::date
           end) w
   cross join lateral private.budget_spent(v_b.id, w.period_start, w.period_end) s
   where w.period_end >= v_b.start_date
   order by w.period_start desc;
end;
$$;

-- What counted toward a budget between two dates, per category (largest first).
create function public.budget_breakdown(p_budget_id uuid, p_from date, p_to date)
returns table (
  category_id uuid,
  category_name text,
  color text,
  icon text,
  workspace_id uuid,
  spent_minor bigint,
  tx_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.budgets;
begin
  perform private.require_uid();
  select * into v_b from public.budgets b where b.id = p_budget_id;
  if not found or not private.can_view_budget(v_b) then
    raise exception 'Budget not found.' using errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then
    raise exception 'Choose a valid date range.' using errcode = 'P0001';
  end if;

  return query
  select c.id, c.name, c.color, c.icon, c.workspace_id,
         sum(i.amount_minor)::bigint, count(*)::integer
    from private.budget_items(v_b.id, p_from, p_to) i
    join public.expense_categories c on c.id = i.category_id
   group by c.id
   order by 6 desc, c.name, c.id;
end;
$$;

-- ───────────────────────── privileges ─────────────────────────

revoke execute on function
  public.budget_breakdown(uuid, date, date),
  public.create_budget(jsonb),
  public.update_budget(uuid, jsonb, timestamptz),
  public.archive_budget(uuid),
  public.restore_budget(uuid),
  public.delete_budget(uuid),
  public.list_budgets(uuid, date, boolean, uuid),
  public.budget_history(uuid, date, integer)
from public, anon;

grant execute on function
  public.budget_breakdown(uuid, date, date),
  public.create_budget(jsonb),
  public.update_budget(uuid, jsonb, timestamptz),
  public.archive_budget(uuid),
  public.restore_budget(uuid),
  public.delete_budget(uuid),
  public.list_budgets(uuid, date, boolean, uuid),
  public.budget_history(uuid, date, integer)
to authenticated;
