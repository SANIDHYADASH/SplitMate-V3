-- SplitMate 0014 · global search

-- Substring search on expense titles (participants already have a trigram index).
create index expenses_title_trgm_idx on public.expenses using gin (lower(title) extensions.gin_trgm_ops);

-- One query across everything the caller can see. Visibility mirrors the RLS policies:
-- active workspaces memberships, live expenses/settlements, own or workspace budgets.
create function public.search_all(p_query text, p_limit integer default 6)
returns table (
  kind text,
  id uuid,
  workspace_id uuid,
  workspace_name text,
  title text,
  subtitle text,
  amount_minor bigint,
  currency text,
  occurred_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_q text := lower(left(btrim(coalesce(p_query, '')), 100));
  v_limit integer := least(greatest(coalesce(p_limit, 6), 1), 20);
  v_escaped text;
  v_like text;
  v_prefix text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if char_length(v_q) < 2 then
    return;
  end if;

  v_escaped := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  v_like := '%' || v_escaped || '%';
  v_prefix := v_escaped || '%';

  return query
  with ws as (
    select w.id, w.name, w.description, w.default_currency, w.archived_at
      from public.workspaces w
     where w.id in (select private.my_workspace_ids())
  )
  (
    select 'workspace'::text, ws.id, ws.id, ws.name, ws.name,
           case when ws.archived_at is not null then 'Archived workspace' else left(ws.description, 120) end,
           null::bigint, ws.default_currency, null::date
      from ws
     where lower(ws.name) like v_like or lower(coalesce(ws.description, '')) like v_like
     order by lower(ws.name) like v_prefix desc, ws.archived_at nulls first, ws.name
     limit v_limit
  )
  union all
  (
    select 'expense'::text, e.id, e.workspace_id, ws.name, e.title, c.name,
           e.amount_minor, ws.default_currency, e.expense_date
      from public.expenses e
      join ws on ws.id = e.workspace_id
      left join public.expense_categories c on c.id = e.category_id
     where e.deleted_at is null
       and (lower(e.title) like v_like or e.search @@ plainto_tsquery('simple', v_q))
     order by lower(e.title) like v_prefix desc, e.expense_date desc, e.created_at desc
     limit v_limit
  )
  union all
  (
    select 'settlement'::text, s.id, s.workspace_id, ws.name,
           pf.display_name || ' → ' || pt.display_name, left(s.notes, 120),
           s.amount_minor, ws.default_currency, s.settled_on
      from public.settlements s
      join ws on ws.id = s.workspace_id
      join public.participants pf on pf.id = s.from_participant_id
      join public.participants pt on pt.id = s.to_participant_id
     where s.deleted_at is null
       and (pf.name_normalized like v_like or pt.name_normalized like v_like
            or lower(coalesce(s.notes, '')) like v_like)
     order by s.settled_on desc, s.created_at desc
     limit v_limit
  )
  union all
  (
    select 'participant'::text, p.id, p.workspace_id, ws.name, p.display_name,
           case
             when p.archived_at is not null then 'Archived'
             when p.user_id is null then 'Guest'
             else 'Member'
           end,
           null::bigint, null::text, null::date
      from public.participants p
      join ws on ws.id = p.workspace_id
     where p.name_normalized like v_like
     order by p.name_normalized like v_prefix desc, p.archived_at nulls first, p.display_name
     limit v_limit
  )
  union all
  (
    select 'category'::text, c.id, c.workspace_id, ws.name, c.name, null::text,
           null::bigint, null::text, null::date
      from public.expense_categories c
      join ws on ws.id = c.workspace_id
     where c.archived_at is null and lower(c.name) like v_like
     order by lower(c.name) like v_prefix desc, c.name
     limit v_limit
  )
  union all
  (
    select 'budget'::text, b.id, b.workspace_id, bw.name, b.name,
           case when b.scope = 'personal' then 'Personal budget' else 'Workspace budget' end,
           b.amount_minor,
           case when b.scope = 'personal' then pr.preferred_currency else bw.default_currency end,
           null::date
      from public.budgets b
      left join public.workspaces bw on bw.id = b.workspace_id
      left join public.profiles pr on pr.id = b.owner_user_id
     where b.archived_at is null
       and (
         (b.scope = 'workspace' and b.workspace_id in (select ws.id from ws))
         or (b.scope = 'personal' and b.owner_user_id = v_uid)
       )
       and lower(b.name) like v_like
     order by lower(b.name) like v_prefix desc, b.name
     limit v_limit
  );
end;
$$;

revoke execute on function public.search_all(text, integer) from public, anon;
grant execute on function public.search_all(text, integer) to authenticated;
