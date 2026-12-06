-- SplitMate 0010 · expense engine: split computation, expense RPCs, listing, history, receipt limit
--
-- Conventions as in 0009: public RPCs are SECURITY DEFINER with search_path = '', check permissions
-- themselves, raise P0001 (user-safe message) or 42501 (not allowed). Money is bigint minor units.
--
-- Split payload (jsonb array, list order = position):
--   [{ "participant_id": uuid, "exact_minor": int, "percent_bp": int, "shares_hundredths": int,
--      "adjustment_minor": int }, …]   – only the input of the chosen method is read.
-- The algorithm mirrors src/lib/domain/splits.ts (tests/db/expenses.test.ts checks parity):
-- floor each share, give leftover minor units to the largest remainders, ties by position.

-- ───────────────────────── helpers ─────────────────────────

-- Integer from a jsonb object key; null when absent/null; P0001 for non-integers or out-of-range values.
create function private.jsonb_int(p_object jsonb, p_key text)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb := p_object -> p_key;
  n numeric;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return null;
  end if;
  if jsonb_typeof(v) <> 'number' then
    raise exception 'Invalid value for %.', p_key using errcode = 'P0001';
  end if;
  n := (v #>> '{}')::numeric;
  if n <> trunc(n) or abs(n) > 999999999999 then
    raise exception 'Invalid value for %.', p_key using errcode = 'P0001';
  end if;
  return n::bigint;
end;
$$;

create function private.compute_splits(p_amount bigint, p_method public.split_method, p_entries jsonb)
returns table (
  participant_id uuid,
  "position" smallint,
  share_minor bigint,
  input_exact_minor bigint,
  input_percent_bp integer,
  input_shares numeric(12, 2),
  input_adjustment_minor bigint
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_n integer;
  v_pids uuid[];
  v_ex bigint[];
  v_bp bigint[];
  v_sh bigint[];
  v_adj bigint[];
  v_weights numeric[];
  v_base numeric := p_amount;
  v_total numeric;
  v_shares numeric[] := '{}';
  v_rems numeric[] := '{}';
  v_left numeric;
  v_idx integer;
  i integer;
begin
  if p_amount is null or p_amount < 1 or p_amount > 999999999999 then
    raise exception 'Enter an amount greater than zero.' using errcode = 'P0001';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'Choose at least one person to split with.' using errcode = 'P0001';
  end if;
  v_n := jsonb_array_length(p_entries);
  if v_n > 100 then
    raise exception 'An expense can be split between at most 100 people.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_entries) x
     where jsonb_typeof(x) <> 'object' or private.try_uuid(x ->> 'participant_id') is null
  ) then
    raise exception 'The split contains an invalid person.' using errcode = 'P0001';
  end if;

  select array_agg(private.try_uuid(t.x ->> 'participant_id') order by t.ord),
         array_agg(private.jsonb_int(t.x, 'exact_minor') order by t.ord),
         array_agg(private.jsonb_int(t.x, 'percent_bp') order by t.ord),
         array_agg(private.jsonb_int(t.x, 'shares_hundredths') order by t.ord),
         array_agg(private.jsonb_int(t.x, 'adjustment_minor') order by t.ord)
    into v_pids, v_ex, v_bp, v_sh, v_adj
    from jsonb_array_elements(p_entries) with ordinality as t(x, ord);

  if (select count(distinct u) from unnest(v_pids) u) <> v_n then
    raise exception 'Each person can only be included once.' using errcode = 'P0001';
  end if;

  if p_method = 'equal' then
    v_weights := array_fill(1::numeric, array[v_n]);

  elsif p_method = 'exact' then
    for i in 1..v_n loop
      if v_ex[i] is null then
        raise exception 'Enter an amount for each person.' using errcode = 'P0001';
      elsif v_ex[i] < 0 then
        raise exception 'Split amounts cannot be negative.' using errcode = 'P0001';
      end if;
      v_shares := v_shares || v_ex[i]::numeric;
    end loop;
    if (select sum(s) from unnest(v_shares) s) <> p_amount then
      raise exception 'The split amounts must add up to the total.' using errcode = 'P0001';
    end if;

  elsif p_method = 'percentage' then
    for i in 1..v_n loop
      if v_bp[i] is null then
        raise exception 'Enter a percentage for each person.' using errcode = 'P0001';
      elsif v_bp[i] not between 0 and 10000 then
        raise exception 'Percentages must be between 0 and 100.' using errcode = 'P0001';
      end if;
    end loop;
    if (select sum(b) from unnest(v_bp) b) <> 10000 then
      raise exception 'Percentages must add up to 100%%.' using errcode = 'P0001';
    end if;
    v_weights := v_bp::numeric[];

  elsif p_method = 'shares' then
    for i in 1..v_n loop
      if v_sh[i] is null then
        raise exception 'Enter a number of shares for each person.' using errcode = 'P0001';
      elsif v_sh[i] not between 1 and 100000000 then
        raise exception 'Shares must be greater than 0 and at most 1,000,000.' using errcode = 'P0001';
      end if;
    end loop;
    v_weights := v_sh::numeric[];

  else -- adjustment
    for i in 1..v_n loop
      v_adj[i] := coalesce(v_adj[i], 0);
    end loop;
    v_base := p_amount - (select sum(a) from unnest(v_adj) a);
    if v_base < 0 then
      raise exception 'Adjustments are larger than the amount.' using errcode = 'P0001';
    end if;
    v_weights := array_fill(1::numeric, array[v_n]);
  end if;

  -- Largest-remainder apportionment of v_base by v_weights.
  if v_weights is not null then
    select sum(w) into v_total from unnest(v_weights) w;
    for i in 1..v_n loop
      v_shares := v_shares || div(v_base * v_weights[i], v_total);
      v_rems := v_rems || mod(v_base * v_weights[i], v_total);
    end loop;
    v_left := v_base - (select sum(s) from unnest(v_shares) s);
    for v_idx in
      select r.i from unnest(v_rems) with ordinality as r(rem, i) order by r.rem desc, r.i limit v_left::bigint
    loop
      v_shares[v_idx] := v_shares[v_idx] + 1;
    end loop;
  end if;

  if p_method = 'adjustment' then
    for i in 1..v_n loop
      v_shares[i] := v_shares[i] + v_adj[i];
      if v_shares[i] < 0 then
        raise exception 'A share would be negative. Reduce the deductions.' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  return query
  select v_pids[g.i],
         (g.i - 1)::smallint,
         v_shares[g.i]::bigint,
         case when p_method = 'exact' then v_ex[g.i] end,
         case when p_method = 'percentage' then v_bp[g.i]::integer end,
         case when p_method = 'shares' then round(v_sh[g.i]::numeric / 100, 2)::numeric(12, 2) end,
         case when p_method = 'adjustment' then v_adj[g.i] end
    from generate_series(1, v_n) as g(i);
end;
$$;

-- "₹1,234.50" for notification texts (fixed western grouping; the UI formats per locale).
create function private.format_minor(p_workspace_id uuid, p_minor bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(c.symbol, w.default_currency || ' ') || to_char(p_minor::numeric / 100, 'FM999,999,999,990.00')
    from public.workspaces w
    left join public.currencies c on c.code = w.default_currency
   where w.id = p_workspace_id;
$$;

-- Validates the payload and writes the expense + splits. p_expense_id null → create.
-- Archived categories, payment methods and participants are only accepted when the expense already used them.
create function private.save_expense(p_workspace_id uuid, p_expense_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.expenses;
  v_old_participants uuid[] := '{}';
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

  v_category := private.try_uuid(p_payload ->> 'category_id');
  select c.archived_at into v_category_archived
    from public.expense_categories c where c.id = v_category and c.workspace_id = p_workspace_id;
  if not found then
    raise exception 'Choose a category.' using errcode = 'P0001';
  end if;
  if v_category_archived is not null and v_category is distinct from v_old.category_id then
    raise exception 'This category is archived. Choose another one.' using errcode = 'P0001';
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
      workspace_id, title, description, notes, amount_minor, category_id, payment_method_id,
      expense_date, paid_by_participant_id, split_method, updated_by
    ) values (
      p_workspace_id, v_title, v_description, v_notes, v_amount, v_category, v_method,
      v_date, v_payer, v_split_method, v_uid
    )
    returning id into v_id;
  else
    v_id := p_expense_id;
    update public.expenses e
       set title = v_title,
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

-- Users (active members only, never the actor) involved in an expense as payer or split participant.
create function private.expense_audience(p_expense_id uuid, p_extra_participants uuid[] default '{}')
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.user_id), '{}')
    from public.expenses e
    join public.participants p
      on p.workspace_id = e.workspace_id
     and (p.id = e.paid_by_participant_id
       or p.id = any(p_extra_participants)
       or exists (select 1 from public.expense_splits s where s.expense_id = e.id and s.participant_id = p.id))
    join public.workspace_members m
      on m.workspace_id = e.workspace_id and m.user_id = p.user_id and m.status = 'active'
   where e.id = p_expense_id
     and p.user_id is distinct from auth.uid();
$$;

-- ───────────────────────── expense RPCs ─────────────────────────

create function public.create_expense(p_workspace_id uuid, p_expense jsonb)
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

  -- Paid on someone else's behalf: tell the payer.
  select p.user_id into v_payer_user
    from public.participants p
    join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.status = 'active'
   where p.id = v_e.paid_by_participant_id;
  if v_payer_user is not null and v_payer_user <> v_uid then
    perform private.notify(
      array[v_payer_user], p_workspace_id, 'expense_on_behalf',
      v_actor || ' recorded an expense paid by you',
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

-- p_expected_updated_at (optional): optimistic concurrency – rejects the save when someone else changed
-- the expense after the editor loaded it.
create function public.update_expense(p_expense_id uuid, p_expense jsonb, p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_old public.expenses;
  v_new public.expenses;
  v_before uuid[];
begin
  select * into v_old from public.expenses e where e.id = p_expense_id for update;
  if not found or not private.is_member(v_old.workspace_id) then
    raise exception 'Expense not found.' using errcode = 'P0001';
  end if;
  if v_old.deleted_at is not null then
    raise exception 'This expense is deleted. Restore it before editing.' using errcode = 'P0001';
  end if;
  if not private.can_edit_expense(p_expense_id) then
    perform private.require_permission(v_old.workspace_id, 'edit_any_expense');
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
  if p_expected_updated_at is not null and v_old.updated_at <> p_expected_updated_at then
    raise exception 'Someone else changed this expense while you were editing. Reload to see the latest version.'
      using errcode = 'P0001';
  end if;

  select array_agg(s.participant_id) into v_before from public.expense_splits s where s.expense_id = p_expense_id;
  v_before := coalesce(v_before, '{}') || v_old.paid_by_participant_id;

  perform private.save_expense(v_old.workspace_id, p_expense_id, p_expense);

  select * into v_new from public.expenses e where e.id = p_expense_id;
  perform private.notify(
    private.expense_audience(p_expense_id, v_before), v_old.workspace_id, 'expense_updated',
    private.display_name(v_uid) || ' updated “' || v_new.title || '”',
    'Total ' || private.format_minor(v_old.workspace_id, v_new.amount_minor),
    '/w/' || v_old.workspace_id || '/expenses/' || p_expense_id,
    jsonb_build_object('expense_id', p_expense_id)
  );
end;
$$;

-- Admins, or the creator when members may delete their own expenses.
create function private.require_expense_deleter(p_expense_id uuid)
returns public.expenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e public.expenses;
begin
  select * into v_e from public.expenses e where e.id = p_expense_id for update;
  if not found or not private.is_member(v_e.workspace_id) then
    raise exception 'Expense not found.' using errcode = 'P0001';
  end if;
  if not (
    private.has_permission(v_e.workspace_id, 'admin')
    or (v_e.created_by = auth.uid() and private.has_permission(v_e.workspace_id, 'delete_own_expense'))
  ) then
    perform private.require_permission(v_e.workspace_id, 'admin');
  end if;
  return v_e;
end;
$$;

create function public.delete_expense(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_e public.expenses;
begin
  v_e := private.require_expense_deleter(p_expense_id);
  if v_e.deleted_at is not null then
    raise exception 'This expense is already deleted.' using errcode = 'P0001';
  end if;
  update public.expenses e
     set deleted_at = now(), deleted_by = v_uid, updated_by = v_uid
   where e.id = p_expense_id;
  perform private.notify(
    private.expense_audience(p_expense_id), v_e.workspace_id, 'expense_deleted',
    private.display_name(v_uid) || ' deleted “' || v_e.title || '”',
    'Total ' || private.format_minor(v_e.workspace_id, v_e.amount_minor) || '. Balances no longer include it.',
    '/w/' || v_e.workspace_id || '/expenses',
    jsonb_build_object('expense_id', p_expense_id)
  );
end;
$$;

create function public.restore_expense(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_e public.expenses;
begin
  v_e := private.require_expense_deleter(p_expense_id);
  if v_e.deleted_at is null then
    raise exception 'This expense is not deleted.' using errcode = 'P0001';
  end if;
  update public.expenses e
     set deleted_at = null, deleted_by = null, updated_by = v_uid
   where e.id = p_expense_id;
  perform private.notify(
    private.expense_audience(p_expense_id), v_e.workspace_id, 'expense_updated',
    private.display_name(v_uid) || ' restored “' || v_e.title || '”',
    'Total ' || private.format_minor(v_e.workspace_id, v_e.amount_minor),
    '/w/' || v_e.workspace_id || '/expenses/' || p_expense_id,
    jsonb_build_object('expense_id', p_expense_id)
  );
end;
$$;

-- ───────────────────────── listing and history ─────────────────────────

-- Filtered, sorted, paginated expense list with per-row counts and the caller's share.
-- p_deleted = true lists deleted expenses instead (creator's own, or all for admins – same rule as RLS).
-- total_count / total_amount_minor describe the whole filtered set, not just the page.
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
  p_offset integer default 0
)
returns table (
  id uuid,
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
  total_amount_minor bigint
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
  select e.id, e.title, e.amount_minor, e.expense_date, e.category_id, e.payment_method_id,
         e.paid_by_participant_id, e.split_method, e.created_by, e.created_at, e.deleted_at,
         (select count(*)::integer from public.expense_splits s where s.expense_id = e.id),
         (select count(*)::integer from public.receipts r where r.expense_id = e.id),
         (select s.share_minor from public.expense_splits s where s.expense_id = e.id and s.participant_id = v_me),
         count(*) over (),
         (sum(e.amount_minor) over ())::bigint
    from public.expenses e
   where e.workspace_id = p_workspace_id
     and case
           when coalesce(p_deleted, false) then e.deleted_at is not null and (e.created_by = v_uid or v_admin)
           else e.deleted_at is null
         end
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

create index audit_logs_split_expense_idx
  on public.audit_logs ((coalesce(new_data ->> 'expense_id', old_data ->> 'expense_id')))
  where entity_type = 'expense_splits';

-- Change history of one expense (row + split audit entries), oldest first. Same visibility as the expense.
create function public.expense_history(p_expense_id uuid)
returns table (
  id bigint,
  created_at timestamptz,
  actor_id uuid,
  actor_name text,
  entity_type text,
  action text,
  old_data jsonb,
  new_data jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_e public.expenses;
begin
  select * into v_e from public.expenses e where e.id = p_expense_id;
  if not found
     or not private.is_member(v_e.workspace_id)
     or (v_e.deleted_at is not null and v_e.created_by is distinct from v_uid and not private.is_admin(v_e.workspace_id))
  then
    raise exception 'Expense not found.' using errcode = 'P0001';
  end if;

  return query
  select a.id, a.created_at, a.actor_id,
         case when a.actor_id is not null then private.display_name(a.actor_id) end,
         a.entity_type, a.action, a.old_data, a.new_data
    from public.audit_logs a
   where a.workspace_id = v_e.workspace_id
     and (
       (a.entity_type = 'expenses' and a.entity_id = v_e.id)
       or (a.entity_type = 'expense_splits'
         and (coalesce(a.new_data ->> 'expense_id', a.old_data ->> 'expense_id') = v_e.id::text
           or a.entity_id in (select s.id from public.expense_splits s where s.expense_id = v_e.id)))
     )
   order by a.created_at, a.id
   limit 1000;
end;
$$;

-- ───────────────────────── receipts ─────────────────────────

create function private.check_receipt_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialises concurrent uploads for the same expense.
  perform 1 from public.expenses e where e.id = new.expense_id for update;
  if (select count(*) from public.receipts r where r.expense_id = new.expense_id) >= 10 then
    raise exception 'An expense can have at most 10 receipts.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger receipts_limit before insert on public.receipts
  for each row execute function private.check_receipt_limit();

-- ───────────────────────── privileges ─────────────────────────

revoke execute on function
  public.create_expense(uuid, jsonb),
  public.update_expense(uuid, jsonb, timestamptz),
  public.delete_expense(uuid),
  public.restore_expense(uuid),
  public.list_expenses(uuid, text, uuid, uuid, uuid, date, date, bigint, bigint, boolean, text, integer, integer),
  public.expense_history(uuid)
from public, anon;

grant execute on function
  public.create_expense(uuid, jsonb),
  public.update_expense(uuid, jsonb, timestamptz),
  public.delete_expense(uuid),
  public.restore_expense(uuid),
  public.list_expenses(uuid, text, uuid, uuid, uuid, date, date, bigint, bigint, boolean, text, integer, integer),
  public.expense_history(uuid)
to authenticated;
