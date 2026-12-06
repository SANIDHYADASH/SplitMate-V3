-- SplitMate 0007 · access helpers, row level security, privileges
--
-- Model: every public table has RLS enabled. The `authenticated` role gets SELECT plus a minimal
-- column-level allow-list of direct writes. Financial writes (expenses, splits, settlements,
-- budgets, memberships, invitations) go through SECURITY DEFINER RPCs that enforce permissions.
-- `anon` gets nothing. Any later migration that creates a table must repeat this pattern.

-- ───────────────────────── helpers (SECURITY DEFINER → no RLS recursion) ─────────────────────────

create function private.my_workspace_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id
    from public.workspace_members m
   where m.user_id = auth.uid() and m.status = 'active';
$$;

create function private.member_role(p_workspace_id uuid)
returns public.workspace_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
    from public.workspace_members m
   where m.workspace_id = p_workspace_id and m.user_id = auth.uid() and m.status = 'active';
$$;

create function private.is_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members m
     where m.workspace_id = p_workspace_id and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

-- Read-level admin check (also true for archived workspaces).
create function private.is_admin(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.member_role(p_workspace_id) in ('owner', 'admin'), false);
$$;

-- Write-level permission check. Archived workspaces are read-only (only 'view_reports' passes).
create function private.has_permission(p_workspace_id uuid, p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.workspace_role;
  v_archived boolean;
  s public.workspace_settings;
begin
  if p_permission not in (
    'member', 'admin', 'owner', 'add_guests', 'edit_any_expense', 'delete_own_expense',
    'record_settlements', 'manage_budgets', 'view_reports', 'manage_categories', 'manage_members'
  ) then
    raise exception 'Unknown permission: %', p_permission using errcode = '22023';
  end if;

  v_role := private.member_role(p_workspace_id);
  if v_role is null then
    return false;
  end if;

  select w.archived_at is not null into v_archived from public.workspaces w where w.id = p_workspace_id;
  if v_archived and p_permission <> 'view_reports' then
    return false;
  end if;

  if p_permission = 'member' then
    return true;
  elsif p_permission = 'owner' then
    return v_role = 'owner';
  elsif v_role = 'owner' then
    return true;
  end if;

  select * into s from public.workspace_settings ws where ws.workspace_id = p_workspace_id;

  if p_permission = 'manage_members' then
    return v_role = 'admin' and coalesce(s.admins_can_manage_members, false);
  elsif v_role = 'admin' then
    return true;
  end if;

  return coalesce(
    case p_permission
      when 'add_guests' then s.members_can_add_guests
      when 'edit_any_expense' then s.members_can_edit_any_expense
      when 'delete_own_expense' then s.members_can_delete_own_expense
      when 'record_settlements' then s.members_can_record_settlements
      when 'manage_budgets' then s.members_can_manage_budgets
      when 'view_reports' then s.members_can_view_reports
      when 'manage_categories' then s.members_can_manage_categories
      else false
    end,
    false
  );
end;
$$;

create function private.my_participant_id(p_workspace_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.participants p where p.workspace_id = p_workspace_id and p.user_id = auth.uid();
$$;

create function private.my_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.email from public.profiles p where p.id = auth.uid();
$$;

-- Profiles are visible to yourself, to anyone you share (or shared) a workspace with,
-- and to admins reviewing your pending join request.
create function private.can_see_profile(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = auth.uid()
      or exists (
        select 1
          from public.workspace_members me
          join public.workspace_members other on other.workspace_id = me.workspace_id
         where me.user_id = auth.uid() and me.status = 'active' and other.user_id = p_user_id
      )
      or exists (
        select 1
          from public.workspace_invitations i
          join public.workspace_members me on me.workspace_id = i.workspace_id
         where i.user_id = p_user_id and i.status = 'pending'
           and me.user_id = auth.uid() and me.status = 'active' and me.role in ('owner', 'admin')
      );
$$;

create function private.can_edit_expense(p_expense_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.expenses e
      join public.participants payer on payer.id = e.paid_by_participant_id
     where e.id = p_expense_id
       and e.deleted_at is null
       and private.has_permission(e.workspace_id, 'member')
       and (
         e.created_by = auth.uid()
         or payer.user_id = auth.uid()
         or private.has_permission(e.workspace_id, 'edit_any_expense')
       )
  );
$$;

-- Guest contact data: workspace admins and the guest's creator only.
create function private.can_access_guest_contact(p_participant_id uuid, p_for_write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.participants p
      join public.workspace_members m
        on m.workspace_id = p.workspace_id and m.user_id = auth.uid() and m.status = 'active'
      join public.workspaces w on w.id = p.workspace_id
     where p.id = p_participant_id
       and p.user_id is null
       and (m.role in ('owner', 'admin') or p.created_by = auth.uid())
       and (not p_for_write or w.archived_at is null)
  );
$$;

-- Receipt objects live at `{workspace_id}/{expense_id}/{file}`.
create function private.can_upload_receipt(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_object_name, '/');
  v_workspace uuid;
  v_expense uuid;
begin
  if cardinality(v_parts) <> 3 or v_parts[3] = '' then
    return false;
  end if;
  v_workspace := private.try_uuid(v_parts[1]);
  v_expense := private.try_uuid(v_parts[2]);
  return v_workspace is not null and v_expense is not null and exists (
    select 1 from public.expenses e where e.id = v_expense and e.workspace_id = v_workspace
  ) and private.can_edit_expense(v_expense);
end;
$$;

grant execute on function
  private.my_workspace_ids(),
  private.member_role(uuid),
  private.is_member(uuid),
  private.is_admin(uuid),
  private.has_permission(uuid, text),
  private.my_participant_id(uuid),
  private.my_email(),
  private.can_see_profile(uuid),
  private.can_edit_expense(uuid),
  private.can_access_guest_contact(uuid, boolean),
  private.can_upload_receipt(text)
to authenticated;

-- ───────────────────────── enable RLS everywhere ─────────────────────────

alter table public.currencies enable row level security;
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_settings enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.workspace_join_attempts enable row level security;
alter table public.participants enable row level security;
alter table public.participant_contacts enable row level security;
alter table public.payment_methods enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.receipts enable row level security;
alter table public.settlements enable row level security;
alter table public.budgets enable row level security;
alter table public.budget_categories enable row level security;
alter table public.budget_alerts enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.audit_logs enable row level security;

-- ───────────────────────── policies ─────────────────────────

create policy "currencies: readable" on public.currencies
  for select to authenticated using (true);

create policy "profiles: visible to self and co-members" on public.profiles
  for select to authenticated using (private.can_see_profile(id));
create policy "profiles: update self" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "workspaces: members read" on public.workspaces
  for select to authenticated using (id in (select private.my_workspace_ids()));
create policy "workspaces: admins update" on public.workspaces
  for update to authenticated
  using (private.has_permission(id, 'admin'))
  with check (private.has_permission(id, 'admin'));

create policy "workspace_settings: members read" on public.workspace_settings
  for select to authenticated using (workspace_id in (select private.my_workspace_ids()));
create policy "workspace_settings: owner updates" on public.workspace_settings
  for update to authenticated
  using (private.has_permission(workspace_id, 'owner'))
  with check (private.has_permission(workspace_id, 'owner'));

create policy "workspace_members: members read; users read own" on public.workspace_members
  for select to authenticated
  using (workspace_id in (select private.my_workspace_ids()) or user_id = (select auth.uid()));

create policy "workspace_invitations: admins and invitee read" on public.workspace_invitations
  for select to authenticated
  using (
    private.is_admin(workspace_id)
    or user_id = (select auth.uid())
    or (kind = 'email_invite' and email = (select private.my_email()))
  );

create policy "participants: members read" on public.participants
  for select to authenticated using (workspace_id in (select private.my_workspace_ids()));
create policy "participants: add guests" on public.participants
  for insert to authenticated
  with check (user_id is null and private.has_permission(workspace_id, 'add_guests'));
create policy "participants: edit guests (creator or admin)" on public.participants
  for update to authenticated
  using (
    user_id is null and (
      private.has_permission(workspace_id, 'admin')
      or (created_by = (select auth.uid()) and private.has_permission(workspace_id, 'add_guests'))
    )
  )
  with check (
    user_id is null and (
      private.has_permission(workspace_id, 'admin')
      or (created_by = (select auth.uid()) and private.has_permission(workspace_id, 'add_guests'))
    )
  );

create policy "participant_contacts: admins and creator read" on public.participant_contacts
  for select to authenticated using (private.can_access_guest_contact(participant_id, false));
create policy "participant_contacts: admins and creator insert" on public.participant_contacts
  for insert to authenticated with check (private.can_access_guest_contact(participant_id, true));
create policy "participant_contacts: admins and creator update" on public.participant_contacts
  for update to authenticated
  using (private.can_access_guest_contact(participant_id, true))
  with check (private.can_access_guest_contact(participant_id, true));
create policy "participant_contacts: admins and creator delete" on public.participant_contacts
  for delete to authenticated using (private.can_access_guest_contact(participant_id, true));

create policy "payment_methods: system + own workspaces read" on public.payment_methods
  for select to authenticated
  using (workspace_id is null or workspace_id in (select private.my_workspace_ids()));
create policy "payment_methods: managers insert" on public.payment_methods
  for insert to authenticated
  with check (workspace_id is not null and private.has_permission(workspace_id, 'manage_categories'));
create policy "payment_methods: managers update" on public.payment_methods
  for update to authenticated
  using (workspace_id is not null and private.has_permission(workspace_id, 'manage_categories'))
  with check (workspace_id is not null and private.has_permission(workspace_id, 'manage_categories'));
create policy "payment_methods: managers delete" on public.payment_methods
  for delete to authenticated
  using (workspace_id is not null and private.has_permission(workspace_id, 'manage_categories'));

create policy "expense_categories: members read" on public.expense_categories
  for select to authenticated using (workspace_id in (select private.my_workspace_ids()));
create policy "expense_categories: managers insert" on public.expense_categories
  for insert to authenticated with check (private.has_permission(workspace_id, 'manage_categories'));
create policy "expense_categories: managers update" on public.expense_categories
  for update to authenticated
  using (private.has_permission(workspace_id, 'manage_categories'))
  with check (private.has_permission(workspace_id, 'manage_categories'));
create policy "expense_categories: managers delete" on public.expense_categories
  for delete to authenticated using (private.has_permission(workspace_id, 'manage_categories'));

create policy "expenses: members read (deleted: creator/admins)" on public.expenses
  for select to authenticated
  using (
    workspace_id in (select private.my_workspace_ids())
    and (deleted_at is null or created_by = (select auth.uid()) or private.is_admin(workspace_id))
  );

create policy "expense_splits: members read" on public.expense_splits
  for select to authenticated using (workspace_id in (select private.my_workspace_ids()));

create policy "receipts: members read" on public.receipts
  for select to authenticated using (workspace_id in (select private.my_workspace_ids()));
create policy "receipts: expense editors attach" on public.receipts
  for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and private.can_edit_expense(expense_id));
create policy "receipts: uploader or admin delete" on public.receipts
  for delete to authenticated
  using (
    (uploaded_by = (select auth.uid()) and private.can_edit_expense(expense_id))
    or private.has_permission(workspace_id, 'admin')
  );

create policy "settlements: members read (voided: recorder/admins)" on public.settlements
  for select to authenticated
  using (
    workspace_id in (select private.my_workspace_ids())
    and (deleted_at is null or recorded_by = (select auth.uid()) or private.is_admin(workspace_id))
  );

create policy "budgets: workspace members or personal owner read" on public.budgets
  for select to authenticated
  using (
    (scope = 'workspace' and workspace_id in (select private.my_workspace_ids()))
    or (scope = 'personal' and owner_user_id = (select auth.uid()))
  );

-- Sub-queries on budgets are themselves filtered by the budgets policy above.
create policy "budget_categories: follow budget" on public.budget_categories
  for select to authenticated using (exists (select 1 from public.budgets b where b.id = budget_id));
create policy "budget_alerts: follow budget" on public.budget_alerts
  for select to authenticated using (exists (select 1 from public.budgets b where b.id = budget_id));

create policy "notifications: own read" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: own mark read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: own delete" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "notification_preferences: own read" on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notification_preferences: own insert" on public.notification_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "notification_preferences: own update" on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notification_preferences: own delete" on public.notification_preferences
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "audit_logs: admins all; members financial history" on public.audit_logs
  for select to authenticated
  using (
    (workspace_id is not null and (
      private.is_admin(workspace_id)
      or (
        workspace_id in (select private.my_workspace_ids())
        and entity_type in ('expenses', 'expense_splits', 'settlements')
      )
    ))
    or (workspace_id is null and actor_id = (select auth.uid()))
  );

-- ───────────────────────── privileges ─────────────────────────
-- Supabase grants ALL on new public tables to anon/authenticated by default; start from zero.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on
  public.currencies,
  public.profiles,
  public.workspaces,
  public.workspace_settings,
  public.workspace_members,
  public.workspace_invitations,
  public.participants,
  public.participant_contacts,
  public.payment_methods,
  public.expense_categories,
  public.expenses,
  public.expense_splits,
  public.receipts,
  public.settlements,
  public.budgets,
  public.budget_categories,
  public.budget_alerts,
  public.notifications,
  public.notification_preferences,
  public.audit_logs
to authenticated;

grant update (full_name, avatar_path, preferred_currency, time_zone, date_format, theme)
  on public.profiles to authenticated;

grant update (name, description, icon_emoji, icon_path, default_currency)
  on public.workspaces to authenticated;

grant update (
  members_can_add_guests, members_can_edit_any_expense, members_can_delete_own_expense,
  members_can_record_settlements, members_can_manage_budgets, members_can_view_reports,
  members_can_manage_categories, admins_can_manage_members
) on public.workspace_settings to authenticated;

grant insert (workspace_id, display_name), update (display_name, archived_at)
  on public.participants to authenticated;

grant insert (participant_id, workspace_id, email, phone), update (email, phone), delete
  on public.participant_contacts to authenticated;

grant insert (workspace_id, name, icon, sort_order), update (name, icon, sort_order, archived_at), delete
  on public.payment_methods to authenticated;

grant insert (workspace_id, name, icon, color, sort_order), update (name, icon, color, sort_order, archived_at), delete
  on public.expense_categories to authenticated;

grant insert (expense_id, workspace_id, storage_path, file_name, mime_type, size_bytes), delete
  on public.receipts to authenticated;

grant update (read_at), delete on public.notifications to authenticated;

grant insert (user_id, type, in_app), update (in_app), delete
  on public.notification_preferences to authenticated;
