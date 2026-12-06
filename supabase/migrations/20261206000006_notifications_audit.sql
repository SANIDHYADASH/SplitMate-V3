-- SplitMate 0006 · notifications and audit log

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  type public.notification_type not null,
  title text not null check (char_length(title) between 1 and 200),
  body text check (char_length(body) <= 1000),
  -- Internal paths only (prevents open redirects from notification links).
  link text check (link ~ '^/[^/\\]'),
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_user_unread_idx on public.notifications (user_id) where read_at is null;
create index notifications_workspace_idx on public.notifications (workspace_id);

create table public.notification_preferences (
  user_id uuid not null references public.profiles (id) on delete cascade,
  type public.notification_type not null,
  in_app boolean not null default true,
  primary key (user_id, type)
);

-- Fan-out helper used by RPCs/triggers. Honours preferences (missing row = enabled).
create function private.notify(
  p_user_ids uuid[],
  p_workspace_id uuid,
  p_type public.notification_type,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_data jsonb default '{}'
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, workspace_id, type, title, body, link, data)
  select distinct u, p_workspace_id, p_type, left(p_title, 200), left(p_body, 1000), p_link, coalesce(p_data, '{}')
    from unnest(p_user_ids) as u
   where u is not null
     and not exists (
       select 1 from public.notification_preferences np
        where np.user_id = u and np.type = p_type and not np.in_app
     );
$$;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  actor_id uuid,
  entity_type text not null,
  entity_id uuid,
  action text not null check (action in ('insert', 'update', 'delete', 'soft_delete', 'restore', 'archive')),
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_workspace_entity_idx
  on public.audit_logs (workspace_id, entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

-- Generic row audit. Updates store only changed columns; no-op updates are skipped.
create function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_old jsonb;
  v_new jsonb;
  v_old_changed jsonb := '{}';
  v_new_changed jsonb := '{}';
  v_action text;
  v_key text;
begin
  if tg_op = 'INSERT' then
    v_row := to_jsonb(new) - 'search';
    v_new := v_row;
    v_action := 'insert';
  elsif tg_op = 'DELETE' then
    v_row := to_jsonb(old) - 'search';
    v_old := v_row;
    v_action := 'delete';
  else
    v_row := to_jsonb(new) - 'search';
    v_old := to_jsonb(old) - 'search';
    for v_key in select jsonb_object_keys(v_row) loop
      if v_key <> 'updated_at' and v_row -> v_key is distinct from v_old -> v_key then
        v_old_changed := v_old_changed || jsonb_build_object(v_key, v_old -> v_key);
        v_new_changed := v_new_changed || jsonb_build_object(v_key, v_row -> v_key);
      end if;
    end loop;
    if v_new_changed = '{}'::jsonb then
      return null;
    end if;
    v_action := case
      when v_new_changed ? 'deleted_at' and v_row ->> 'deleted_at' is not null then 'soft_delete'
      when v_new_changed ? 'deleted_at' then 'restore'
      when v_new_changed ? 'archived_at' and v_row ->> 'archived_at' is not null then 'archive'
      when v_new_changed ? 'archived_at' then 'restore'
      else 'update'
    end;
    v_old := v_old_changed;
    v_new := v_new_changed;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    case when tg_table_name = 'workspaces' then (v_row ->> 'id')::uuid else (v_row ->> 'workspace_id')::uuid end,
    auth.uid(),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'workspace_id')::uuid,
    v_action,
    v_old,
    v_new
  );
  return null;
end;
$$;

create trigger audit_workspaces after insert or update or delete on public.workspaces
  for each row execute function private.audit_row();
create trigger audit_workspace_settings after update on public.workspace_settings
  for each row execute function private.audit_row();
create trigger audit_workspace_members after insert or update or delete on public.workspace_members
  for each row execute function private.audit_row();
create trigger audit_participants after insert or update or delete on public.participants
  for each row execute function private.audit_row();
create trigger audit_expense_categories after insert or update or delete on public.expense_categories
  for each row execute function private.audit_row();
create trigger audit_expenses after insert or update or delete on public.expenses
  for each row execute function private.audit_row();
create trigger audit_expense_splits after insert or update or delete on public.expense_splits
  for each row execute function private.audit_row();
create trigger audit_settlements after insert or update or delete on public.settlements
  for each row execute function private.audit_row();
create trigger audit_budgets after insert or update or delete on public.budgets
  for each row execute function private.audit_row();
