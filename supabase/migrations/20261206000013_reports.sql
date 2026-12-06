-- SplitMate 0013 · reporting: filtered aggregates, transaction and settlement ledgers
--
-- Reports cover one or more workspaces the caller may report on (`view_reports`, also allowed for archived
-- workspaces). Workspaces without that permission are silently left out, so a cross-workspace request never
-- reveals anything the caller could not open individually. Amounts are never converted between currencies
-- (D1): the app only requests workspaces sharing one display currency at a time.
-- All RPCs are SECURITY DEFINER with search_path = '' and check access themselves.

-- ───────────────────────── private helpers ─────────────────────────

-- Requested workspaces the caller may report on (at most 100 ids).
create function private.report_scope(p_workspace_ids uuid[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_uid();
  if p_workspace_ids is null or cardinality(p_workspace_ids) = 0 or cardinality(p_workspace_ids) > 100 then
    raise exception 'Choose between 1 and 100 workspaces.' using errcode = 'P0001';
  end if;
  return coalesce(
    (select array_agg(distinct w) from unnest(p_workspace_ids) w where private.has_permission(w, 'view_reports')),
    '{}'
  );
end;
$$;

create function private.check_report_range(p_from date, p_to date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660
     or p_from < date '2000-01-01' or p_to > date '2100-12-31' then
    raise exception 'Choose a valid date range.' using errcode = 'P0001';
  end if;
end;
$$;

-- Live expenses matching the report filters. `p_participant_id` keeps expenses the participant paid for or
-- shares in.
create function private.report_expenses(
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

-- ───────────────────────── public RPCs ─────────────────────────

-- Every aggregate a report needs in one round trip:
--   summary      total / count / largest / caller's share / paid by the caller
--   by_category  per category (with the caller's share)
--   by_person    per participant: paid, own share, expense counts
--   by_workspace per workspace in scope (zero rows included)
--   by_method    per payment method (null = not specified)
--   trend        per day / week (Monday) / month bucket, gaps filled with zeros (≤ 400 buckets)
create function public.report_data(
  p_workspace_ids uuid[],
  p_from date,
  p_to date,
  p_category_id uuid default null,
  p_participant_id uuid default null,
  p_payment_method_id uuid default null,
  p_bucket text default 'month'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_ws uuid[];
  v_result jsonb;
begin
  perform private.check_report_range(p_from, p_to);
  if p_bucket is null or p_bucket not in ('day', 'week', 'month') then
    raise exception 'Choose a valid grouping.' using errcode = 'P0001';
  end if;
  if (
    select count(*) from generate_series(
      date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, ('1 ' || p_bucket)::interval
    )
  ) > 400 then
    raise exception 'Choose a coarser grouping for this date range.' using errcode = 'P0001';
  end if;
  v_ws := private.report_scope(p_workspace_ids);

  with e as materialized (
    select * from private.report_expenses(v_ws, p_from, p_to, p_category_id, p_participant_id, p_payment_method_id)
  ),
  me as (
    select p.id from public.participants p where p.user_id = v_uid and p.workspace_id = any (v_ws)
  ),
  splits as materialized (
    select s.expense_id, s.participant_id, s.share_minor
      from public.expense_splits s
      join e on e.id = s.expense_id
  ),
  mine as (
    select s.expense_id, sum(s.share_minor) as share_minor
      from splits s
     where s.participant_id in (select id from me)
     group by s.expense_id
  ),
  ex as (
    select e.*, coalesce(m.share_minor, 0) as my_share_minor
      from e
      left join mine m on m.expense_id = e.id
  )
  select jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'total_minor', coalesce(sum(ex.amount_minor), 0),
        'count', count(*),
        'max_minor', coalesce(max(ex.amount_minor), 0),
        'my_share_minor', coalesce(sum(ex.my_share_minor), 0),
        'paid_by_me_minor', coalesce(
          sum(ex.amount_minor) filter (where ex.paid_by_participant_id in (select id from me)), 0
        ),
        'workspace_count', cardinality(v_ws)
      )
      from ex
    ),
    'by_category', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name, x.category_id), '[]')
        from (
          select c.id as category_id, c.workspace_id, c.name, c.color, c.icon,
                 sum(ex.amount_minor) as total_minor, count(*) as count,
                 sum(ex.my_share_minor) as my_share_minor
            from ex
            join public.expense_categories c on c.id = ex.category_id
           group by c.id
        ) x
    ),
    'by_person', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.share_minor desc, x.display_name, x.participant_id), '[]')
        from (
          select p.id as participant_id, p.workspace_id, p.display_name,
                 p.user_id is null as is_guest, coalesce(p.user_id = v_uid, false) as is_me,
                 coalesce(pd.paid_minor, 0) as paid_minor, coalesce(pd.paid_count, 0) as paid_count,
                 coalesce(sh.share_minor, 0) as share_minor, coalesce(sh.share_count, 0) as share_count
            from public.participants p
            left join (
              select ex.paid_by_participant_id as pid, sum(ex.amount_minor) as paid_minor, count(*) as paid_count
                from ex group by ex.paid_by_participant_id
            ) pd on pd.pid = p.id
            left join (
              select s.participant_id as pid, sum(s.share_minor) as share_minor, count(*) as share_count
                from splits s group by s.participant_id
            ) sh on sh.pid = p.id
           where p.workspace_id = any (v_ws) and (pd.pid is not null or sh.pid is not null)
        ) x
    ),
    'by_workspace', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name, x.workspace_id), '[]')
        from (
          select w.id as workspace_id, w.name, w.default_currency,
                 coalesce(sum(ex.amount_minor), 0) as total_minor, count(ex.id) as count,
                 coalesce(sum(ex.my_share_minor), 0) as my_share_minor
            from public.workspaces w
            left join ex on ex.workspace_id = w.id
           where w.id = any (v_ws)
           group by w.id
        ) x
    ),
    'by_method', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.total_minor desc, x.name), '[]')
        from (
          select ex.payment_method_id, coalesce(pm.name, 'Not specified') as name,
                 coalesce(pm.icon, 'circle-help') as icon,
                 sum(ex.amount_minor) as total_minor, count(*) as count
            from ex
            left join public.payment_methods pm on pm.id = ex.payment_method_id
           group by ex.payment_method_id, pm.name, pm.icon
        ) x
    ),
    'trend', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.bucket_start), '[]')
        from (
          select b::date as bucket_start,
                 coalesce(sum(ex.amount_minor), 0) as total_minor, count(ex.id) as count,
                 coalesce(sum(ex.my_share_minor), 0) as my_share_minor
            from generate_series(
                   date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, ('1 ' || p_bucket)::interval
                 ) b
            left join ex on date_trunc(p_bucket, ex.expense_date::timestamp) = b
           group by b
        ) x
    )
  ) into v_result;

  return v_result;
end;
$$;

-- Itemised expenses for the ledger report and exports, newest first. `total_count` repeats the full count.
create function public.report_transactions(
  p_workspace_ids uuid[],
  p_from date,
  p_to date,
  p_category_id uuid default null,
  p_participant_id uuid default null,
  p_payment_method_id uuid default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  title text,
  expense_date date,
  amount_minor bigint,
  category_name text,
  paid_by_name text,
  payment_method_name text,
  split_method public.split_method,
  participant_count integer,
  my_share_minor bigint,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := private.require_uid();
  v_ws uuid[];
begin
  perform private.check_report_range(p_from, p_to);
  if p_limit is null or p_limit < 1 or p_limit > 1000 or p_offset is null or p_offset < 0 or p_offset > 1000000 then
    raise exception 'Invalid page.' using errcode = 'P0001';
  end if;
  v_ws := private.report_scope(p_workspace_ids);

  return query
  with e as materialized (
    select * from private.report_expenses(v_ws, p_from, p_to, p_category_id, p_participant_id, p_payment_method_id)
  )
  select e.id, e.workspace_id, w.name, e.title, e.expense_date, e.amount_minor, c.name, pp.display_name,
         coalesce(pm.name, 'Not specified'), e.split_method,
         (select count(*)::integer from public.expense_splits s where s.expense_id = e.id),
         coalesce((
           select sum(s.share_minor)::bigint
             from public.expense_splits s
             join public.participants p on p.id = s.participant_id
            where s.expense_id = e.id and p.user_id = v_uid
         ), 0),
         count(*) over ()
    from e
    join public.workspaces w on w.id = e.workspace_id
    join public.expense_categories c on c.id = e.category_id
    join public.participants pp on pp.id = e.paid_by_participant_id
    left join public.payment_methods pm on pm.id = e.payment_method_id
   order by e.expense_date desc, e.created_at desc, e.id
   limit p_limit offset p_offset;
end;
$$;

-- Recorded (non-voided) settlements in the range, newest first. `p_participant_id` keeps payments the
-- participant sent or received; the category filter does not apply to settlements.
create function public.report_settlements(
  p_workspace_ids uuid[],
  p_from date,
  p_to date,
  p_participant_id uuid default null,
  p_payment_method_id uuid default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  settled_on date,
  from_name text,
  to_name text,
  amount_minor bigint,
  payment_method_name text,
  notes text,
  involves_me boolean,
  total_count bigint,
  total_minor numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := private.require_uid();
  v_ws uuid[];
begin
  perform private.check_report_range(p_from, p_to);
  if p_limit is null or p_limit < 1 or p_limit > 1000 or p_offset is null or p_offset < 0 or p_offset > 1000000 then
    raise exception 'Invalid page.' using errcode = 'P0001';
  end if;
  v_ws := private.report_scope(p_workspace_ids);

  return query
  select st.id, st.workspace_id, w.name, st.settled_on, pf.display_name, pt.display_name, st.amount_minor,
         coalesce(pm.name, 'Not specified'), st.notes,
         coalesce(pf.user_id = v_uid, false) or coalesce(pt.user_id = v_uid, false),
         count(*) over (), sum(st.amount_minor) over ()
    from public.settlements st
    join public.workspaces w on w.id = st.workspace_id
    join public.participants pf on pf.id = st.from_participant_id
    join public.participants pt on pt.id = st.to_participant_id
    left join public.payment_methods pm on pm.id = st.payment_method_id
   where st.workspace_id = any (v_ws)
     and st.deleted_at is null
     and st.settled_on between p_from and p_to
     and (p_participant_id is null or p_participant_id in (st.from_participant_id, st.to_participant_id))
     and (p_payment_method_id is null or st.payment_method_id = p_payment_method_id)
   order by st.settled_on desc, st.created_at desc, st.id
   limit p_limit offset p_offset;
end;
$$;

-- ───────────────────────── privileges ─────────────────────────
-- Existing indexes serve these queries: expenses (workspace_id, expense_date desc) where live,
-- expense_splits (expense_id, …) / (participant_id), settlements (workspace_id, settled_on desc) where live.

revoke execute on function
  private.report_scope(uuid[]),
  private.check_report_range(date, date),
  private.report_expenses(uuid[], date, date, uuid, uuid, uuid)
from public, anon, authenticated;

revoke execute on function
  public.report_data(uuid[], date, date, uuid, uuid, uuid, text),
  public.report_transactions(uuid[], date, date, uuid, uuid, uuid, integer, integer),
  public.report_settlements(uuid[], date, date, uuid, uuid, integer, integer)
from public, anon;

grant execute on function
  public.report_data(uuid[], date, date, uuid, uuid, uuid, text),
  public.report_transactions(uuid[], date, date, uuid, uuid, uuid, integer, integer),
  public.report_settlements(uuid[], date, date, uuid, uuid, integer, integer)
to authenticated;
