-- SplitMate 0016 · income entries
--
-- An expense row with kind = 'income' is money one person received (paid_by_participant_id) that belongs
-- to the people in its split. It runs the other way to an expense: the receiver owes each person their share.
--   net = paid − owed − income received + income share + sent − received
-- Income is not spending: budgets, reports and spending insights only count kind = 'expense'.

create type public.entry_kind as enum ('expense', 'income');

alter table public.expenses add column kind public.entry_kind not null default 'expense';
alter table public.expenses alter column category_id drop not null;
alter table public.expenses
  add constraint expenses_category_required check (kind = 'income' or category_id is not null);

-- ───────────────────────── writes ─────────────────────────

-- As in 0010, plus `kind` ('expense' default | 'income'); income may leave the category empty.
create or replace function private.save_expense(p_workspace_id uuid, p_expense_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.expenses;
  v_old_participants uuid[] := '{}';
  v_kind public.entry_kind;
  v_title text;
  v_description text;
  v_notes text;
  v_amount bigint;
  v_date_text text;
  v_date date;
  v_category uuid;
  v_category_archived timestamptz;
  v_method_text text;
  v_method uuid;
  v_method_archived timestamptz;
  v_payer uuid;
  v_payer_row public.participants;
  v_split_method public.split_method;
  v_computed jsonb;
  v_bad_name text;
  v_id uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid expense.' using errcode = 'P0001';
  end if;
  if p_expense_id is not null then
    select * into v_old from public.expenses e where e.id = p_expense_id;
    select coalesce(array_agg(s.participant_id), '{}') into v_old_participants
      from public.expense_splits s where s.expense_id = p_expense_id;
  end if;

  if coalesce(p_payload ->> 'kind', 'expense') not in ('expense', 'income') then
    raise exception 'Choose expense or income.' using errcode = 'P0001';
  end if;
  v_kind := coalesce(p_payload ->> 'kind', 'expense')::public.entry_kind;

  v_title := btrim(coalesce(p_payload ->> 'title', ''));
  if char_length(v_title) not between 1 and 120 then
    raise exception 'Title must be between 1 and 120 characters.' using errcode = 'P0001';
  end if;
  v_description := nullif(btrim(coalesce(p_payload ->> 'description', '')), '');
  if char_length(v_description) > 1000 then
    raise exception 'Description must be at most 1000 characters.' using errcode = 'P0001';
  end if;
  v_notes := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  if char_length(v_notes) > 2000 then
    raise exception 'Notes must be at most 2000 characters.' using errcode = 'P0001';
  end if;

  v_amount := private.jsonb_int(p_payload, 'amount_minor');
  if v_amount is null or v_amount < 1 then
    raise exception 'Enter an amount greater than zero.' using errcode = 'P0001';
  end if;

  v_date_text := p_payload ->> 'expense_date';
  if v_date_text is null or v_date_text !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Enter a valid date.' using errcode = 'P0001';
  end if;
  begin
    v_date := v_date_text::date;
  exception when others then
    raise exception 'Enter a valid date.' using errcode = 'P0001';
  end;
  if v_date not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'Choose a date between 2000 and 2100.' using errcode = 'P0001';
  end if;

  v_category := private.try_uuid(nullif(p_payload ->> 'category_id', ''));
  if v_category is not null or v_kind = 'expense' then
    select c.archived_at into v_category_archived
      from public.expense_categories c where c.id = v_category and c.workspace_id = p_workspace_id;
    if not found then
      raise exception 'Choose a category.' using errcode = 'P0001';
    end if;
    if v_category_archived is not null and v_category is distinct from v_old.category_id then
      raise exception 'This category is archived. Choose another one.' using errcode = 'P0001';
    end if;
  end if;

  v_method_text := nullif(p_payload ->> 'payment_method_id', '');
  if v_method_text is not null then
    v_method := private.try_uuid(v_method_text);
    select pm.archived_at into v_method_archived
      from public.payment_methods pm
     where pm.id = v_method and (pm.workspace_id is null or pm.workspace_id = p_workspace_id);
    if not found then
      raise exception 'Choose a valid payment method.' using errcode = 'P0001';
    end if;
    if v_method_archived is not null and v_method is distinct from v_old.payment_method_id then
      raise exception 'This payment method is archived. Choose another one.' using errcode = 'P0001';
    end if;
  end if;

  v_payer := private.try_uuid(p_payload ->> 'paid_by_participant_id');
  select * into v_payer_row from public.participants p where p.id = v_payer and p.workspace_id = p_workspace_id;
  if not found then
    if v_kind = 'income' then
      raise exception 'Choose who received the money.' using errcode = 'P0001';
    end if;
    raise exception 'Choose who paid.' using errcode = 'P0001';
  end if;
  if v_payer_row.archived_at is not null and v_payer is distinct from v_old.paid_by_participant_id then
    raise exception '% is archived and cannot be chosen as the payer.', v_payer_row.display_name using errcode = 'P0001';
  end if;

  if coalesce(p_payload ->> 'split_method', '') not in ('equal', 'exact', 'percentage', 'shares', 'adjustment') then
    raise exception 'Choose how to split the expense.' using errcode = 'P0001';
  end if;
  v_split_method := (p_payload ->> 'split_method')::public.split_method;

  select coalesce(jsonb_agg(to_jsonb(s) order by s."position"), '[]')
    into v_computed
    from private.compute_splits(v_amount, v_split_method, p_payload -> 'splits') s;

  if exists (
    select 1 from jsonb_to_recordset(v_computed) as s(participant_id uuid)
      left join public.participants p on p.id = s.participant_id and p.workspace_id = p_workspace_id
     where p.id is null
  ) then
    raise exception 'Someone in the split is not part of this workspace.' using errcode = 'P0001';
  end if;
  select p.display_name into v_bad_name
    from jsonb_to_recordset(v_computed) as s(participant_id uuid)
    join public.participants p on p.id = s.participant_id
   where p.archived_at is not null and not (p.id = any(v_old_participants))
   limit 1;
  if v_bad_name is not null then
    raise exception '% is archived and cannot be added to expenses.', v_bad_name using errcode = 'P0001';
  end if;

  if p_expense_id is null then
    insert into public.expenses (
      workspace_id, kind, title, description, notes, amount_minor, category_id, payment_method_id,
      expense_date, paid_by_participant_id, split_method, updated_by
    ) values (
      p_workspace_id, v_kind, v_title, v_description, v_notes, v_amount, v_category, v_method,
      v_date, v_payer, v_split_method, v_uid
    )
    returning id into v_id;
  else
    v_id := p_expense_id;
    update public.expenses e
       set kind = v_kind,
           title = v_title,
           description = v_description,
           notes = v_notes,
           amount_minor = v_amount,
           category_id = v_category,
           payment_method_id = v_method,
           expense_date = v_date,
           paid_by_participant_id = v_payer,
           split_method = v_split_method,
           updated_by = v_uid
     where e.id = v_id;

    -- Only rewrite the splits when they changed (keeps the audit history meaningful).
    if not exists (
      (select s.participant_id, s.position, s.share_minor, s.input_exact_minor, s.input_percent_bp,
              s.input_shares, s.input_adjustment_minor
         from public.expense_splits s where s.expense_id = v_id
       except
       select * from jsonb_to_recordset(v_computed) as c(
         participant_id uuid, "position" smallint, share_minor bigint, input_exact_minor bigint,
         input_percent_bp integer, input_shares numeric, input_adjustment_minor bigint))
      union all
      (select * from jsonb_to_recordset(v_computed) as c(
         participant_id uuid, "position" smallint, share_minor bigint, input_exact_minor bigint,
         input_percent_bp integer, input_shares numeric, input_adjustment_minor bigint)
       except
       select s.participant_id, s.position, s.share_minor, s.input_exact_minor, s.input_percent_bp,
              s.input_shares, s.input_adjustment_minor
         from public.expense_splits s where s.expense_id = v_id)
    ) then
      return v_id;
    end if;
    delete from public.expense_splits s where s.expense_id = v_id;
  end if;

  insert into public.expense_splits (
    expense_id, workspace_id, participant_id, position, share_minor,
    input_exact_minor, input_percent_bp, input_shares, input_adjustment_minor
  )
  select v_id, p_workspace_id, c.participant_id, c."position", c.share_minor,
         c.input_exact_minor, c.input_percent_bp, c.input_shares, c.input_adjustment_minor
    from jsonb_to_recordset(v_computed) as c(
      participant_id uuid, "position" smallint, share_minor bigint, input_exact_minor bigint,
      input_percent_bp integer, input_shares numeric, input_adjustment_minor bigint);

  return v_id;
end;
$$;

create or replace function public.create_expense(p_workspace_id uuid, p_expense jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_id uuid;
  v_e public.expenses;
  v_actor text;
  v_link text;
  v_payer_user uuid;
  r record;
begin
  perform private.require_permission(p_workspace_id, 'member');
  v_id := private.save_expense(p_workspace_id, null, p_expense);

  select * into v_e from public.expenses e where e.id = v_id;
  v_actor := private.display_name(v_uid);
  v_link := '/w/' || p_workspace_id || '/expenses/' || v_id;

  -- Paid (or received) on someone else's behalf: tell that person.
  select p.user_id into v_payer_user
    from public.participants p
    join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.status = 'active'
   where p.id = v_e.paid_by_participant_id;
  if v_payer_user is not null and v_payer_user <> v_uid then
    perform private.notify(
      array[v_payer_user], p_workspace_id, 'expense_on_behalf',
      v_actor || case when v_e.kind = 'income' then ' recorded income received by you'
                      else ' recorded an expense paid by you' end,
      v_e.title || ' · ' || private.format_minor(p_workspace_id, v_e.amount_minor),
      v_link, jsonb_build_object('expense_id', v_id)
    );
  end if;

  for r in
    select p.user_id, s.share_minor
      from public.expense_splits s
      join public.participants p on p.id = s.participant_id
      join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.status = 'active'
     where s.expense_id = v_id and p.user_id <> v_uid and p.user_id is distinct from v_payer_user
  loop
    perform private.notify(
      array[r.user_id], p_workspace_id, 'expense_created',
      v_actor || ' added “' || v_e.title || '”',
      'Total ' || private.format_minor(p_workspace_id, v_e.amount_minor)
        || ' · your share ' || private.format_minor(p_workspace_id, r.share_minor),
      v_link, jsonb_build_object('expense_id', v_id)
    );
  end loop;
  return v_id;
end;
$$;

-- ───────────────────────── balances ─────────────────────────

drop function public.workspace_balances(uuid);

create function public.workspace_balances(p_workspace_id uuid)
returns table (
  participant_id uuid,
  paid_minor bigint,
  owed_minor bigint,
  income_received_minor bigint,
  income_share_minor bigint,
  sent_minor bigint,
  received_minor bigint,
  net_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_uid();
  if not private.is_member(p_workspace_id) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;

  return query
  with paid as (
    select e.paid_by_participant_id as pid,
           coalesce(sum(e.amount_minor) filter (where e.kind = 'expense'), 0) as amt,
           coalesce(sum(e.amount_minor) filter (where e.kind = 'income'), 0) as inc
      from public.expenses e
     where e.workspace_id = p_workspace_id and e.deleted_at is null
     group by 1
  ), owed as (
    select s.participant_id as pid,
           coalesce(sum(s.share_minor) filter (where e.kind = 'expense'), 0) as amt,
           coalesce(sum(s.share_minor) filter (where e.kind = 'income'), 0) as inc
      from public.expense_splits s
      join public.expenses e on e.id = s.expense_id
     where s.workspace_id = p_workspace_id and e.deleted_at is null
     group by 1
  ), sent as (
    select st.from_participant_id as pid, sum(st.amount_minor) as amt
      from public.settlements st
     where st.workspace_id = p_workspace_id and st.deleted_at is null
     group by 1
  ), received as (
    select st.to_participant_id as pid, sum(st.amount_minor) as amt
      from public.settlements st
     where st.workspace_id = p_workspace_id and st.deleted_at is null
     group by 1
  )
  select p.id,
         coalesce(paid.amt, 0)::bigint,
         coalesce(owed.amt, 0)::bigint,
         coalesce(paid.inc, 0)::bigint,
         coalesce(owed.inc, 0)::bigint,
         coalesce(sent.amt, 0)::bigint,
         coalesce(received.amt, 0)::bigint,
         (coalesce(paid.amt, 0) - coalesce(owed.amt, 0) - coalesce(paid.inc, 0) + coalesce(owed.inc, 0)
           + coalesce(sent.amt, 0) - coalesce(received.amt, 0))::bigint
    from public.participants p
    left join paid on paid.pid = p.id
    left join owed on owed.pid = p.id
    left join sent on sent.pid = p.id
    left join received on received.pid = p.id
   where p.workspace_id = p_workspace_id
   order by p.name_normalized, p.id;
end;
$$;

-- Expense: each split participant owes the payer. Income: the receiver owes each split participant.
create or replace function public.pairwise_balances(p_workspace_id uuid)
returns table (debtor_id uuid, creditor_id uuid, amount_minor bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_uid();
  if not private.is_member(p_workspace_id) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;

  return query
  with edges as (
    select case when e.kind = 'income' then e.paid_by_participant_id else s.participant_id end as debtor,
           case when e.kind = 'income' then s.participant_id else e.paid_by_participant_id end as creditor,
           s.share_minor as amt
      from public.expense_splits s
      join public.expenses e on e.id = s.expense_id
     where s.workspace_id = p_workspace_id
       and e.deleted_at is null
       and s.participant_id <> e.paid_by_participant_id
       and s.share_minor > 0
    union all
    select st.to_participant_id, st.from_participant_id, st.amount_minor
      from public.settlements st
     where st.workspace_id = p_workspace_id and st.deleted_at is null
  ), pairs as (
    -- net > 0: a owes b.
    select least(x.debtor, x.creditor) as a,
           greatest(x.debtor, x.creditor) as b,
           sum(case when x.debtor < x.creditor then x.amt else -x.amt end) as net
      from edges x
     group by 1, 2
  )
  select case when pr.net > 0 then pr.a else pr.b end,
         case when pr.net > 0 then pr.b else pr.a end,
         abs(pr.net)::bigint
    from pairs pr
   where pr.net <> 0
   order by abs(pr.net) desc, 1, 2;
end;
$$;

create or replace function public.my_workspace_balances()
returns table (workspace_id uuid, participant_id uuid, net_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select p.workspace_id, p.id
      from public.participants p
      join public.workspace_members m
        on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.status = 'active'
     where p.user_id = auth.uid()
  )
  select mine.workspace_id,
         mine.id,
         (
           coalesce((select sum(case when e.kind = 'income' then -e.amount_minor else e.amount_minor end)
                       from public.expenses e
                      where e.paid_by_participant_id = mine.id and e.deleted_at is null), 0)
           - coalesce((select sum(case when e.kind = 'income' then -s.share_minor else s.share_minor end)
                         from public.expense_splits s
                         join public.expenses e on e.id = s.expense_id
                        where s.participant_id = mine.id and e.deleted_at is null), 0)
           + coalesce((select sum(st.amount_minor) from public.settlements st
                        where st.from_participant_id = mine.id and st.deleted_at is null), 0)
           - coalesce((select sum(st.amount_minor) from public.settlements st
                        where st.to_participant_id = mine.id and st.deleted_at is null), 0)
         )::bigint
    from mine;
$$;

-- ───────────────────────── spending excludes income ─────────────────────────

create or replace function private.budget_items(p_budget_id uuid, p_from date, p_to date)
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
     and e.kind = 'expense'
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
     and e.kind = 'expense'
     and s.share_minor > 0
     and e.deleted_at is null
     and e.expense_date between p_from and p_to
     and (not b.filtered or e.category_id in (
           select bc.category_id from public.budget_categories bc where bc.budget_id = b.id));
$$;

create or replace function private.report_expenses(
  p_workspace_ids uuid[],
  p_from date,
  p_to date,
  p_category_id uuid,
  p_participant_id uuid,
  p_payment_method_id uuid
)
returns setof public.expenses
language sql
stable
security definer
set search_path = ''
as $$
  select e.*
    from public.expenses e
   where e.workspace_id = any (p_workspace_ids)
     and e.kind = 'expense'
     and e.deleted_at is null
     and e.expense_date between p_from and p_to
     and (p_category_id is null or e.category_id = p_category_id)
     and (p_payment_method_id is null or e.payment_method_id = p_payment_method_id)
     and (
       p_participant_id is null
       or e.paid_by_participant_id = p_participant_id
       or exists (
         select 1 from public.expense_splits s where s.expense_id = e.id and s.participant_id = p_participant_id
       )
     );
$$;

-- ───────────────────────── listing ─────────────────────────

drop function public.list_expenses(uuid, text, uuid, uuid, uuid, date, date, bigint, bigint, boolean, text, integer, integer);

-- As in 0010, plus a `p_kind` filter. total_amount_minor sums expenses only; total_income_minor sums income.
create function public.list_expenses(
  p_workspace_id uuid,
  p_search text default null,
  p_category_id uuid default null,
  p_participant_id uuid default null,
  p_payment_method_id uuid default null,
  p_date_from date default null,
  p_date_to date default null,
  p_min_amount bigint default null,
  p_max_amount bigint default null,
  p_deleted boolean default false,
  p_sort text default 'date_desc',
  p_limit integer default 25,
  p_offset integer default 0,
  p_kind public.entry_kind default null
)
returns table (
  id uuid,
  kind public.entry_kind,
  title text,
  amount_minor bigint,
  expense_date date,
  category_id uuid,
  payment_method_id uuid,
  paid_by_participant_id uuid,
  split_method public.split_method,
  created_by uuid,
  created_at timestamptz,
  deleted_at timestamptz,
  participant_count integer,
  receipt_count integer,
  my_share_minor bigint,
  total_count bigint,
  total_amount_minor bigint,
  total_income_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_me uuid;
  v_admin boolean;
  v_search text := nullif(btrim(left(coalesce(p_search, ''), 100)), '');
  v_like text;
  v_query tsquery;
begin
  if not private.is_member(p_workspace_id) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  v_me := private.my_participant_id(p_workspace_id);
  v_admin := private.is_admin(p_workspace_id);
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_query := websearch_to_tsquery('simple', v_search);
  end if;

  return query
  select e.id, e.kind, e.title, e.amount_minor, e.expense_date, e.category_id, e.payment_method_id,
         e.paid_by_participant_id, e.split_method, e.created_by, e.created_at, e.deleted_at,
         (select count(*)::integer from public.expense_splits s where s.expense_id = e.id),
         (select count(*)::integer from public.receipts r where r.expense_id = e.id),
         (select s.share_minor from public.expense_splits s where s.expense_id = e.id and s.participant_id = v_me),
         count(*) over (),
         coalesce(sum(e.amount_minor) filter (where e.kind = 'expense') over (), 0)::bigint,
         coalesce(sum(e.amount_minor) filter (where e.kind = 'income') over (), 0)::bigint
    from public.expenses e
   where e.workspace_id = p_workspace_id
     and case
           when coalesce(p_deleted, false) then e.deleted_at is not null and (e.created_by = v_uid or v_admin)
           else e.deleted_at is null
         end
     and (p_kind is null or e.kind = p_kind)
     and (p_category_id is null or e.category_id = p_category_id)
     and (p_payment_method_id is null or e.payment_method_id = p_payment_method_id)
     and (p_participant_id is null
       or e.paid_by_participant_id = p_participant_id
       or exists (select 1 from public.expense_splits s where s.expense_id = e.id and s.participant_id = p_participant_id))
     and (p_date_from is null or e.expense_date >= p_date_from)
     and (p_date_to is null or e.expense_date <= p_date_to)
     and (p_min_amount is null or e.amount_minor >= p_min_amount)
     and (p_max_amount is null or e.amount_minor <= p_max_amount)
     and (v_search is null
       or e.search @@ v_query
       or e.title ilike v_like
       or coalesce(e.description, '') ilike v_like
       or coalesce(e.notes, '') ilike v_like)
   order by
     case when p_sort = 'date_asc' then e.expense_date end asc,
     case when p_sort = 'amount_desc' then e.amount_minor end desc,
     case when p_sort = 'amount_asc' then e.amount_minor end asc,
     case when p_sort = 'created_desc' then e.created_at end desc,
     case when p_sort = 'title_asc' then lower(e.title) end asc,
     e.expense_date desc,
     e.created_at desc,
     e.id
   limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- ───────────────────────── privileges ─────────────────────────

revoke execute on function
  public.workspace_balances(uuid),
  public.list_expenses(uuid, text, uuid, uuid, uuid, date, date, bigint, bigint, boolean, text, integer, integer, public.entry_kind)
from public, anon;

grant execute on function
  public.workspace_balances(uuid),
  public.list_expenses(uuid, text, uuid, uuid, uuid, date, date, bigint, bigint, boolean, text, integer, integer, public.entry_kind)
to authenticated;
