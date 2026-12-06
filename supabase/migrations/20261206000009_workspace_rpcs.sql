-- SplitMate 0009 · workspace, membership, invitation and guest RPCs
--
-- Conventions: every RPC is SECURITY DEFINER with search_path = '' and checks permissions itself.
-- User-facing failures raise errcode P0001 (message is safe to show) or 42501 (not allowed).
-- EXECUTE is revoked from public/anon and granted to authenticated at the end of this file.

-- ───────────────────────── private helpers ─────────────────────────

create function private.require_uid()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You must be signed in.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create function private.require_permission(p_workspace_id uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.has_permission(p_workspace_id, p_permission) then
    return;
  end if;
  if private.is_member(p_workspace_id)
     and exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.archived_at is not null) then
    raise exception 'This workspace is archived and read-only.' using errcode = 'P0001';
  end if;
  raise exception 'You do not have permission to do this.' using errcode = '42501';
end;
$$;

create function private.display_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), split_part(p.email, '@', 1), 'Someone')
    from public.profiles p
   where p.id = p_user_id;
$$;

-- Users who can act on membership: the owner, plus admins when the workspace allows it.
create function private.member_managers(p_workspace_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.user_id), '{}')
    from public.workspace_members m
    join public.workspace_settings s on s.workspace_id = m.workspace_id
   where m.workspace_id = p_workspace_id
     and m.status = 'active'
     and (m.role = 'owner' or (m.role = 'admin' and s.admins_can_manage_members));
$$;

create function private.active_member_ids(p_workspace_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.user_id), '{}')
    from public.workspace_members m
   where m.workspace_id = p_workspace_id and m.status = 'active';
$$;

create function private.expire_invitations(p_workspace_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.workspace_invitations i
     set status = 'expired'
   where i.workspace_id = p_workspace_id and i.status = 'pending' and i.expires_at <= now();
$$;

-- Inserts or re-activates a membership; the participant row follows via trigger.
-- Any other pending invitation/request for the same person in this workspace is closed.
create function private.activate_membership(
  p_workspace_id uuid,
  p_user_id uuid,
  p_role public.workspace_role,
  p_invited_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role, status, invited_by)
  values (p_workspace_id, p_user_id, p_role, 'active', p_invited_by)
  on conflict on constraint workspace_members_workspace_user_key do update
    set role = excluded.role,
        status = 'active',
        left_at = null,
        joined_at = now(),
        invited_by = excluded.invited_by
    where public.workspace_members.status <> 'active';

  update public.workspace_invitations i
     set status = 'accepted', responded_by = auth.uid(), responded_at = now()
   where i.workspace_id = p_workspace_id
     and i.status = 'pending'
     and (i.user_id = p_user_id or i.email = (select p.email from public.profiles p where p.id = p_user_id));
end;
$$;

create function private.normalize_join_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 8);
$$;

-- 5 failed codes / 15 min, 20 failed / 24 h, 10 successful joins / hour (per user).
create function private.check_join_rate_limit(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.workspace_join_attempts a
       where a.user_id = p_user_id and not a.success and a.created_at > now() - interval '15 minutes') >= 5
     or (select count(*) from public.workspace_join_attempts a
       where a.user_id = p_user_id and not a.success and a.created_at > now() - interval '24 hours') >= 20
     or (select count(*) from public.workspace_join_attempts a
       where a.user_id = p_user_id and a.success and a.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many attempts. Please wait a while and try again.' using errcode = 'P0001';
  end if;
end;
$$;

create function private.normalize_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), '');
$$;

-- Up to 5 existing participants that look like the person being added.
create function private.participant_candidates(p_workspace_id uuid, p_name text, p_email text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with input as (
    select lower(btrim(p_name)) as name,
           nullif(lower(btrim(p_email)), '') as email,
           private.normalize_phone(p_phone) as phone
  ),
  matches as (
    select p.id,
           p.display_name,
           p.is_guest,
           p.archived_at is not null as archived,
           case
             when i.email is not null and c.email = i.email then 'email'
             when i.phone is not null and private.normalize_phone(c.phone) = i.phone then 'phone'
             when p.name_normalized = i.name then 'name'
             else 'similar_name'
           end as reason,
           extensions.similarity(p.name_normalized, i.name) as score
      from public.participants p
      cross join input i
      left join public.participant_contacts c on c.participant_id = p.id
     where p.workspace_id = p_workspace_id
       and (
         (i.email is not null and c.email = i.email)
         or (i.phone is not null and private.normalize_phone(c.phone) = i.phone)
         or p.name_normalized = i.name
         or extensions.similarity(p.name_normalized, i.name) >= 0.4
       )
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id, 'display_name', m.display_name, 'is_guest', m.is_guest,
        'archived', m.archived, 'reason', m.reason
      )
      order by array_position(array['email', 'phone', 'name', 'similar_name'], m.reason), m.score desc
    ),
    '[]'::jsonb
  )
  from (
    select * from matches
     order by array_position(array['email', 'phone', 'name', 'similar_name'], reason), score desc
     limit 5
  ) m;
$$;

-- ───────────────────────── workspaces ─────────────────────────

create function public.create_workspace(
  p_name text,
  p_description text default null,
  p_default_currency text default 'INR',
  p_icon_emoji text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_id uuid;
begin
  if (select count(*) from public.workspaces w
       where w.owner_id = v_uid and w.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You have created too many workspaces recently. Please try again later.' using errcode = 'P0001';
  end if;

  insert into public.workspaces (name, description, default_currency, icon_emoji, owner_id)
  values (
    btrim(p_name),
    nullif(btrim(p_description), ''),
    coalesce(p_default_currency, 'INR'),
    nullif(btrim(p_icon_emoji), ''),
    v_uid
  )
  returning id into v_id;
  return v_id;
end;
$$;

create function public.archive_workspace(p_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_name text;
begin
  perform private.require_permission(p_workspace_id, 'owner');
  update public.workspaces w
     set archived_at = now(), archived_by = v_uid
   where w.id = p_workspace_id
  returning w.name into v_name;

  perform private.notify(
    array_remove(private.active_member_ids(p_workspace_id), v_uid), p_workspace_id, 'workspace_updated',
    v_name || ' was archived', 'The workspace is now read-only.', '/w/' || p_workspace_id
  );
end;
$$;

create function public.restore_workspace(p_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_name text;
begin
  if private.member_role(p_workspace_id) is distinct from 'owner' then
    raise exception 'Only the owner can restore this workspace.' using errcode = '42501';
  end if;
  update public.workspaces w
     set archived_at = null, archived_by = null
   where w.id = p_workspace_id and w.archived_at is not null
  returning w.name into v_name;
  if v_name is null then
    raise exception 'This workspace is not archived.' using errcode = 'P0001';
  end if;

  perform private.notify(
    array_remove(private.active_member_ids(p_workspace_id), v_uid), p_workspace_id, 'workspace_updated',
    v_name || ' was restored', null, '/w/' || p_workspace_id
  );
end;
$$;

-- ───────────────────────── join codes ─────────────────────────

create function public.preview_workspace_by_code(p_code text)
returns table (
  workspace_id uuid,
  name text,
  description text,
  icon_emoji text,
  icon_path text,
  member_count integer,
  requires_approval boolean,
  membership text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_code text := private.normalize_join_code(p_code);
  w public.workspaces;
  v_status public.member_status;
begin
  perform private.check_join_rate_limit(v_uid);

  select * into w from public.workspaces x
   where x.join_code = v_code and x.join_enabled and x.archived_at is null;
  if not found then
    insert into public.workspace_join_attempts (user_id, code_tried, success) values (v_uid, v_code, false);
    return;
  end if;

  select m.status into v_status from public.workspace_members m
   where m.workspace_id = w.id and m.user_id = v_uid;

  return query
  select w.id,
         w.name,
         w.description,
         w.icon_emoji,
         w.icon_path,
         (select count(*)::integer from public.workspace_members m
           where m.workspace_id = w.id and m.status = 'active'),
         w.join_requires_approval or v_status is not distinct from 'removed',
         case
           when v_status = 'active' then 'member'
           when exists (
             select 1 from public.workspace_invitations i
              where i.workspace_id = w.id and i.user_id = v_uid and i.kind = 'join_request'
                and i.status = 'pending' and i.expires_at > now()
           ) then 'pending'
           else 'none'
         end;
end;
$$;

-- status: joined | pending (approval needed) | already_member | invalid
create function public.join_workspace(p_code text)
returns table (status text, workspace_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_code text := private.normalize_join_code(p_code);
  w public.workspaces;
  v_member_status public.member_status;
  v_name text;
begin
  perform private.check_join_rate_limit(v_uid);

  select * into w from public.workspaces x
   where x.join_code = v_code and x.join_enabled and x.archived_at is null;
  if not found then
    insert into public.workspace_join_attempts (user_id, code_tried, success) values (v_uid, v_code, false);
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  select m.status into v_member_status from public.workspace_members m
   where m.workspace_id = w.id and m.user_id = v_uid;
  if v_member_status = 'active' then
    return query select 'already_member'::text, w.id;
    return;
  end if;

  insert into public.workspace_join_attempts (user_id, code_tried, success) values (v_uid, v_code, true);
  v_name := private.display_name(v_uid);

  -- Removed members can only come back with approval.
  if w.join_requires_approval or v_member_status = 'removed' then
    perform private.expire_invitations(w.id);
    if not exists (
      select 1 from public.workspace_invitations i
       where i.workspace_id = w.id and i.user_id = v_uid and i.status = 'pending'
    ) then
      insert into public.workspace_invitations (workspace_id, kind, user_id, role)
      values (w.id, 'join_request', v_uid, 'member');
      perform private.notify(
        private.member_managers(w.id), w.id, 'join_request',
        v_name || ' asked to join ' || w.name, 'Review the request on the members page.',
        '/w/' || w.id || '/members', jsonb_build_object('user_id', v_uid)
      );
    end if;
    return query select 'pending'::text, w.id;
    return;
  end if;

  perform private.activate_membership(w.id, v_uid, 'member', null);
  perform private.notify(
    private.member_managers(w.id), w.id, 'member_joined',
    v_name || ' joined ' || w.name, null, '/w/' || w.id || '/members', jsonb_build_object('user_id', v_uid)
  );
  return query select 'joined'::text, w.id;
end;
$$;

create function public.regenerate_join_code(p_workspace_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  perform private.require_permission(p_workspace_id, 'manage_members');
  update public.workspaces w
     set join_code = private.generate_join_code(), join_code_rotated_at = now()
   where w.id = p_workspace_id
  returning w.join_code into v_code;
  return v_code;
end;
$$;

create function public.set_join_settings(p_workspace_id uuid, p_enabled boolean, p_requires_approval boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_workspace_id, 'manage_members');
  update public.workspaces w
     set join_enabled = coalesce(p_enabled, w.join_enabled),
         join_requires_approval = coalesce(p_requires_approval, w.join_requires_approval)
   where w.id = p_workspace_id;
end;
$$;

-- ───────────────────────── invitations & join requests ─────────────────────────

create function public.respond_join_request(p_invitation_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_inv public.workspace_invitations;
  v_ws_name text;
begin
  select * into v_inv from public.workspace_invitations i
   where i.id = p_invitation_id and i.kind = 'join_request'
   for update;
  if not found then
    raise exception 'Join request not found.' using errcode = 'P0001';
  end if;
  perform private.require_permission(v_inv.workspace_id, 'manage_members');
  if v_inv.status <> 'pending' or v_inv.expires_at <= now() then
    raise exception 'This request is no longer pending.' using errcode = 'P0001';
  end if;

  update public.workspace_invitations i
     set status = case when p_accept then 'accepted' else 'declined' end::public.invitation_status,
         responded_by = v_uid,
         responded_at = now()
   where i.id = p_invitation_id;

  select w.name into v_ws_name from public.workspaces w where w.id = v_inv.workspace_id;
  if p_accept then
    perform private.activate_membership(v_inv.workspace_id, v_inv.user_id, v_inv.role, v_uid);
    perform private.notify(
      array[v_inv.user_id], v_inv.workspace_id, 'join_request',
      'You can now access ' || v_ws_name, 'Your request to join was approved.', '/w/' || v_inv.workspace_id
    );
  else
    perform private.notify(
      array[v_inv.user_id], null, 'join_request',
      'Your request to join ' || v_ws_name || ' was declined', null, '/workspaces'
    );
  end if;
end;
$$;

create function public.invite_by_email(p_workspace_id uuid, p_email text, p_role public.workspace_role default 'member')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
  v_ws_name text;
begin
  perform private.require_permission(p_workspace_id, 'manage_members');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'Enter a valid email address.' using errcode = 'P0001';
  end if;
  if p_role = 'owner' then
    raise exception 'Use "Transfer ownership" to make someone the owner.' using errcode = 'P0001';
  end if;
  if p_role = 'admin' and not private.has_permission(p_workspace_id, 'owner') then
    raise exception 'Only the owner can invite admins.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.workspace_members m join public.profiles p on p.id = m.user_id
     where m.workspace_id = p_workspace_id and m.status = 'active' and p.email = v_email
  ) then
    raise exception 'This person is already a member.' using errcode = 'P0001';
  end if;

  perform private.expire_invitations(p_workspace_id);
  insert into public.workspace_invitations (workspace_id, kind, email, role, invited_by)
  values (p_workspace_id, 'email_invite', v_email, p_role, v_uid)
  on conflict (workspace_id, email) where status = 'pending' and email is not null do update
    set role = excluded.role, invited_by = excluded.invited_by, expires_at = now() + interval '14 days'
  returning id into v_id;

  select w.name into v_ws_name from public.workspaces w where w.id = p_workspace_id;
  perform private.notify(
    array(select p.id from public.profiles p where p.email = v_email), null, 'invitation',
    private.display_name(v_uid) || ' invited you to join ' || v_ws_name,
    'Open Workspaces to accept or decline.', '/workspaces', jsonb_build_object('invitation_id', v_id)
  );
  return v_id;
end;
$$;

create function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_inv public.workspace_invitations;
begin
  select * into v_inv from public.workspace_invitations i
   where i.id = p_invitation_id and i.kind = 'email_invite'
   for update;
  if not found then
    raise exception 'Invitation not found.' using errcode = 'P0001';
  end if;
  perform private.require_permission(v_inv.workspace_id, 'manage_members');
  if v_inv.status <> 'pending' then
    raise exception 'This invitation is no longer pending.' using errcode = 'P0001';
  end if;
  update public.workspace_invitations i
     set status = 'revoked', responded_by = v_uid, responded_at = now()
   where i.id = p_invitation_id;
end;
$$;

-- Invitee accepts/declines an email invitation addressed to their (verified) account email.
create function public.respond_invitation(p_invitation_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_inv public.workspace_invitations;
  w public.workspaces;
begin
  select * into v_inv from public.workspace_invitations i
   where i.id = p_invitation_id and i.kind = 'email_invite'
   for update;
  if not found or v_inv.email is distinct from private.my_email() then
    raise exception 'Invitation not found.' using errcode = 'P0001';
  end if;
  if v_inv.status <> 'pending' or v_inv.expires_at <= now() then
    raise exception 'This invitation is no longer valid.' using errcode = 'P0001';
  end if;
  select * into w from public.workspaces x where x.id = v_inv.workspace_id;
  if p_accept and w.archived_at is not null then
    raise exception 'This workspace has been archived.' using errcode = 'P0001';
  end if;

  update public.workspace_invitations i
     set status = case when p_accept then 'accepted' else 'declined' end::public.invitation_status,
         responded_by = v_uid,
         responded_at = now()
   where i.id = p_invitation_id;

  if p_accept then
    perform private.activate_membership(w.id, v_uid, v_inv.role, v_inv.invited_by);
    perform private.notify(
      private.member_managers(w.id) || v_inv.invited_by, w.id, 'member_joined',
      private.display_name(v_uid) || ' joined ' || w.name, null, '/w/' || w.id || '/members',
      jsonb_build_object('user_id', v_uid)
    );
  end if;
  return w.id;
end;
$$;

create function public.cancel_join_request(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  update public.workspace_invitations i
     set status = 'revoked', responded_by = v_uid, responded_at = now()
   where i.id = p_invitation_id and i.kind = 'join_request' and i.user_id = v_uid and i.status = 'pending';
  if not found then
    raise exception 'Join request not found.' using errcode = 'P0001';
  end if;
end;
$$;

-- Pending email invitations addressed to me and my own pending join requests.
create function public.my_pending_invitations()
returns table (
  id uuid,
  kind public.invitation_kind,
  workspace_id uuid,
  workspace_name text,
  workspace_icon_emoji text,
  role public.workspace_role,
  invited_by_name text,
  created_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.kind, w.id, w.name, w.icon_emoji, i.role,
         case when i.invited_by is not null then private.display_name(i.invited_by) end,
         i.created_at, i.expires_at
    from public.workspace_invitations i
    join public.workspaces w on w.id = i.workspace_id
   where i.status = 'pending'
     and i.expires_at > now()
     and w.archived_at is null
     and (
       (i.kind = 'email_invite' and i.email = private.my_email())
       or (i.kind = 'join_request' and i.user_id = auth.uid())
     )
     and not exists (
       select 1 from public.workspace_members m
        where m.workspace_id = w.id and m.user_id = auth.uid() and m.status = 'active'
     )
   order by i.created_at desc;
$$;

-- ───────────────────────── members ─────────────────────────

create function public.set_member_role(p_workspace_id uuid, p_user_id uuid, p_role public.workspace_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_current public.workspace_role;
begin
  perform private.require_permission(p_workspace_id, 'owner');
  if p_role = 'owner' then
    raise exception 'Use "Transfer ownership" to make someone the owner.' using errcode = 'P0001';
  end if;
  if p_user_id = v_uid then
    raise exception 'You cannot change your own role.' using errcode = 'P0001';
  end if;

  select m.role into v_current from public.workspace_members m
   where m.workspace_id = p_workspace_id and m.user_id = p_user_id and m.status = 'active'
   for update;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0001';
  end if;
  if v_current = p_role then
    return;
  end if;

  update public.workspace_members m
     set role = p_role
   where m.workspace_id = p_workspace_id and m.user_id = p_user_id;

  perform private.notify(
    array[p_user_id], p_workspace_id, 'role_changed',
    'You are now ' || case when p_role = 'admin' then 'an admin' else 'a member' end
      || ' of ' || (select w.name from public.workspaces w where w.id = p_workspace_id),
    null, '/w/' || p_workspace_id
  );
end;
$$;

create function public.remove_member(p_workspace_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_target public.workspace_role;
begin
  perform private.require_permission(p_workspace_id, 'manage_members');
  if p_user_id = v_uid then
    raise exception 'Use "Leave workspace" to remove yourself.' using errcode = 'P0001';
  end if;

  select m.role into v_target from public.workspace_members m
   where m.workspace_id = p_workspace_id and m.user_id = p_user_id and m.status = 'active'
   for update;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0001';
  end if;
  if v_target = 'owner' then
    raise exception 'The owner cannot be removed.' using errcode = '42501';
  end if;
  if v_target = 'admin' and not private.has_permission(p_workspace_id, 'owner') then
    raise exception 'Only the owner can remove an admin.' using errcode = '42501';
  end if;

  update public.workspace_members m
     set status = 'removed', left_at = now()
   where m.workspace_id = p_workspace_id and m.user_id = p_user_id;

  perform private.notify(
    array[p_user_id], null, 'member_left',
    'You were removed from ' || (select w.name from public.workspaces w where w.id = p_workspace_id),
    null, '/workspaces'
  );
end;
$$;

-- Leaving is allowed in archived workspaces too; the owner must transfer ownership first.
create function public.leave_workspace(p_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_role public.workspace_role := private.member_role(p_workspace_id);
begin
  if v_role is null then
    raise exception 'You are not a member of this workspace.' using errcode = 'P0001';
  end if;
  if v_role = 'owner' then
    raise exception 'Transfer ownership to another member before leaving.' using errcode = 'P0001';
  end if;

  update public.workspace_members m
     set status = 'left', left_at = now()
   where m.workspace_id = p_workspace_id and m.user_id = v_uid;

  perform private.notify(
    private.member_managers(p_workspace_id), p_workspace_id, 'member_left',
    private.display_name(v_uid) || ' left ' || (select w.name from public.workspaces w where w.id = p_workspace_id),
    null, '/w/' || p_workspace_id || '/members', jsonb_build_object('user_id', v_uid)
  );
end;
$$;

create function public.transfer_ownership(p_workspace_id uuid, p_new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_permission(p_workspace_id, 'owner');
  if p_new_owner_id = v_uid then
    raise exception 'You already own this workspace.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.workspace_members m
     where m.workspace_id = p_workspace_id and m.user_id = p_new_owner_id and m.status = 'active'
  ) then
    raise exception 'The new owner must be an active member.' using errcode = 'P0001';
  end if;

  -- Demote first: the one-owner unique index is not deferrable.
  update public.workspace_members m set role = 'admin'
   where m.workspace_id = p_workspace_id and m.user_id = v_uid;
  update public.workspace_members m set role = 'owner'
   where m.workspace_id = p_workspace_id and m.user_id = p_new_owner_id;
  update public.workspaces w set owner_id = p_new_owner_id where w.id = p_workspace_id;

  perform private.notify(
    array[p_new_owner_id], p_workspace_id, 'role_changed',
    'You are now the owner of ' || (select w.name from public.workspaces w where w.id = p_workspace_id),
    private.display_name(v_uid) || ' transferred ownership to you.', '/w/' || p_workspace_id
  );
end;
$$;

-- ───────────────────────── guest participants ─────────────────────────

-- Without p_confirm, returns {status: 'duplicates', candidates} when similar people already exist.
create function public.create_guest(
  p_workspace_id uuid,
  p_display_name text,
  p_email text default null,
  p_phone text default null,
  p_confirm boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_display_name, ''));
  v_email text := nullif(lower(btrim(p_email)), '');
  v_phone text := nullif(btrim(p_phone), '');
  v_candidates jsonb;
  v_id uuid;
begin
  perform private.require_uid();
  perform private.require_permission(p_workspace_id, 'add_guests');
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Name must be between 1 and 80 characters.' using errcode = 'P0001';
  end if;

  if not coalesce(p_confirm, false) then
    v_candidates := private.participant_candidates(p_workspace_id, v_name, v_email, v_phone);
    if jsonb_array_length(v_candidates) > 0 then
      return jsonb_build_object('status', 'duplicates', 'candidates', v_candidates);
    end if;
  end if;

  if v_email is not null and exists (
    select 1 from public.participant_contacts c where c.workspace_id = p_workspace_id and c.email = v_email
  ) then
    raise exception 'Someone in this workspace already uses this email.' using errcode = 'P0001';
  end if;

  insert into public.participants (workspace_id, display_name) values (p_workspace_id, v_name)
  returning id into v_id;
  if v_email is not null or v_phone is not null then
    insert into public.participant_contacts (participant_id, workspace_id, email, phone)
    values (v_id, p_workspace_id, v_email, v_phone);
  end if;
  return jsonb_build_object('status', 'created', 'id', v_id);
end;
$$;

create function private.require_guest_editor(p_participant_id uuid)
returns public.participants
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.participants;
begin
  select * into v_p from public.participants p where p.id = p_participant_id;
  if not found or v_p.user_id is not null or not private.is_member(v_p.workspace_id) then
    raise exception 'Guest not found.' using errcode = 'P0001';
  end if;
  if not (
    private.has_permission(v_p.workspace_id, 'admin')
    or (v_p.created_by = auth.uid() and private.has_permission(v_p.workspace_id, 'add_guests'))
  ) then
    perform private.require_permission(v_p.workspace_id, 'admin');
  end if;
  return v_p;
end;
$$;

create function public.update_guest(
  p_participant_id uuid,
  p_display_name text,
  p_email text default null,
  p_phone text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.participants;
  v_name text := btrim(coalesce(p_display_name, ''));
  v_email text := nullif(lower(btrim(p_email)), '');
  v_phone text := nullif(btrim(p_phone), '');
begin
  perform private.require_uid();
  v_p := private.require_guest_editor(p_participant_id);
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Name must be between 1 and 80 characters.' using errcode = 'P0001';
  end if;
  if v_email is not null and exists (
    select 1 from public.participant_contacts c
     where c.workspace_id = v_p.workspace_id and c.email = v_email and c.participant_id <> v_p.id
  ) then
    raise exception 'Someone in this workspace already uses this email.' using errcode = 'P0001';
  end if;

  update public.participants p set display_name = v_name where p.id = v_p.id;
  if v_email is null and v_phone is null then
    delete from public.participant_contacts c where c.participant_id = v_p.id;
  else
    insert into public.participant_contacts (participant_id, workspace_id, email, phone)
    values (v_p.id, v_p.workspace_id, v_email, v_phone)
    on conflict (participant_id) do update set email = excluded.email, phone = excluded.phone;
  end if;
end;
$$;

create function public.set_guest_archived(p_participant_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.participants;
begin
  perform private.require_uid();
  v_p := private.require_guest_editor(p_participant_id);
  update public.participants p
     set archived_at = case when p_archived then coalesce(p.archived_at, now()) end
   where p.id = v_p.id;
end;
$$;

-- Merges a guest into a registered member's participant: payer, splits and settlements are
-- re-pointed in one transaction. Expenses that contained both are converted to exact splits so the
-- stored shares stay authoritative. Settlements between the two are voided (they would be self-payments).
create function public.link_guest_to_member(p_guest_id uuid, p_member_participant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_guest public.participants;
  v_member public.participants;
begin
  select * into v_guest from public.participants p where p.id = p_guest_id for update;
  select * into v_member from public.participants p where p.id = p_member_participant_id for update;
  if v_guest.id is null or v_guest.user_id is not null then
    raise exception 'Guest not found.' using errcode = 'P0001';
  end if;
  perform private.require_permission(v_guest.workspace_id, 'admin');
  if v_member.id is null or v_member.user_id is null or v_member.workspace_id <> v_guest.workspace_id then
    raise exception 'Choose a registered member of this workspace.' using errcode = 'P0001';
  end if;

  -- Expenses split between both: fold the guest's share into the member's.
  with overlap as (
    select g.expense_id, g.share_minor
      from public.expense_splits g
      join public.expense_splits m on m.expense_id = g.expense_id and m.participant_id = v_member.id
     where g.participant_id = v_guest.id
  )
  update public.expense_splits s
     set share_minor = s.share_minor + o.share_minor
    from overlap o
   where s.expense_id = o.expense_id and s.participant_id = v_member.id;

  update public.expenses e
     set split_method = 'exact', updated_by = v_uid
   where exists (select 1 from public.expense_splits g where g.expense_id = e.id and g.participant_id = v_guest.id)
     and exists (select 1 from public.expense_splits m where m.expense_id = e.id and m.participant_id = v_member.id);

  update public.expense_splits s
     set input_exact_minor = s.share_minor, input_percent_bp = null, input_shares = null, input_adjustment_minor = null
   where s.expense_id in (
     select g.expense_id from public.expense_splits g
       join public.expense_splits m on m.expense_id = g.expense_id and m.participant_id = v_member.id
      where g.participant_id = v_guest.id
   );

  delete from public.expense_splits g
   where g.participant_id = v_guest.id
     and exists (
       select 1 from public.expense_splits m where m.expense_id = g.expense_id and m.participant_id = v_member.id
     );

  update public.expense_splits s set participant_id = v_member.id where s.participant_id = v_guest.id;
  update public.expenses e set paid_by_participant_id = v_member.id, updated_by = v_uid
   where e.paid_by_participant_id = v_guest.id;

  update public.settlements s
     set deleted_at = now(), deleted_by = v_uid, updated_by = v_uid
   where s.deleted_at is null
     and ((s.from_participant_id = v_guest.id and s.to_participant_id = v_member.id)
       or (s.from_participant_id = v_member.id and s.to_participant_id = v_guest.id));
  update public.settlements s set from_participant_id = v_member.id, updated_by = v_uid
   where s.from_participant_id = v_guest.id and s.to_participant_id <> v_member.id;
  update public.settlements s set to_participant_id = v_member.id, updated_by = v_uid
   where s.to_participant_id = v_guest.id and s.from_participant_id <> v_member.id;

  update public.participants p set archived_at = coalesce(p.archived_at, now()) where p.id = v_guest.id;
end;
$$;

create function public.find_similar_participants(p_workspace_id uuid, p_name text)
returns jsonb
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
  return private.participant_candidates(p_workspace_id, p_name, null, null);
end;
$$;

-- ───────────────────────── privileges ─────────────────────────

revoke execute on function
  public.create_workspace(text, text, text, text),
  public.archive_workspace(uuid),
  public.restore_workspace(uuid),
  public.preview_workspace_by_code(text),
  public.join_workspace(text),
  public.regenerate_join_code(uuid),
  public.set_join_settings(uuid, boolean, boolean),
  public.respond_join_request(uuid, boolean),
  public.invite_by_email(uuid, text, public.workspace_role),
  public.revoke_invitation(uuid),
  public.respond_invitation(uuid, boolean),
  public.cancel_join_request(uuid),
  public.my_pending_invitations(),
  public.set_member_role(uuid, uuid, public.workspace_role),
  public.remove_member(uuid, uuid),
  public.leave_workspace(uuid),
  public.transfer_ownership(uuid, uuid),
  public.create_guest(uuid, text, text, text, boolean),
  public.update_guest(uuid, text, text, text),
  public.set_guest_archived(uuid, boolean),
  public.link_guest_to_member(uuid, uuid),
  public.find_similar_participants(uuid, text)
from public, anon;

grant execute on function
  public.create_workspace(text, text, text, text),
  public.archive_workspace(uuid),
  public.restore_workspace(uuid),
  public.preview_workspace_by_code(text),
  public.join_workspace(text),
  public.regenerate_join_code(uuid),
  public.set_join_settings(uuid, boolean, boolean),
  public.respond_join_request(uuid, boolean),
  public.invite_by_email(uuid, text, public.workspace_role),
  public.revoke_invitation(uuid),
  public.respond_invitation(uuid, boolean),
  public.cancel_join_request(uuid),
  public.my_pending_invitations(),
  public.set_member_role(uuid, uuid, public.workspace_role),
  public.remove_member(uuid, uuid),
  public.leave_workspace(uuid),
  public.transfer_ownership(uuid, uuid),
  public.create_guest(uuid, text, text, text, boolean),
  public.update_guest(uuid, text, text, text),
  public.set_guest_archived(uuid, boolean),
  public.link_guest_to_member(uuid, uuid),
  public.find_similar_participants(uuid, text)
to authenticated;
