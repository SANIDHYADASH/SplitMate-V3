-- SplitMate 0003 · workspaces, membership, invitations, participants (members + guests)

-- 4 symbols from a 32-symbol alphabet (no 0/O/1/I). Each random byte % 32 is unbiased (256 = 8 × 32).
-- Bytes 0–3 of a v4 UUID are fully random, so pgcrypto is not required.
create function private.generate_join_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
begin
  for attempt in 1..50 loop
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    for i in 0..3 loop
      v_code := v_code || substr(alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    if not exists (select 1 from public.workspaces w where w.join_code = v_code) then
      return v_code;
    end if;
  end loop;
  raise exception 'Could not allocate a unique join code' using errcode = 'P0001';
end;
$$;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  icon_emoji text check (char_length(icon_emoji) <= 16),
  icon_path text check (char_length(icon_path) <= 300 and icon_path like id::text || '/%'),
  default_currency text not null default 'INR' references public.currencies (code),
  owner_id uuid not null references public.profiles (id),
  join_code text not null default private.generate_join_code()
    constraint workspaces_join_code_format check (join_code ~ '^[A-HJ-NP-Z2-9]{4}$'),
  join_enabled boolean not null default true,
  join_requires_approval boolean not null default false,
  join_code_rotated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_join_code_key unique (join_code)
);
create index workspaces_owner_id_idx on public.workspaces (owner_id);
create index workspaces_default_currency_idx on public.workspaces (default_currency);
create index workspaces_archived_by_idx on public.workspaces (archived_by);

create table public.workspace_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  members_can_add_guests boolean not null default true,
  members_can_edit_any_expense boolean not null default false,
  members_can_delete_own_expense boolean not null default true,
  members_can_record_settlements boolean not null default true,
  members_can_manage_budgets boolean not null default false,
  members_can_view_reports boolean not null default true,
  members_can_manage_categories boolean not null default false,
  admins_can_manage_members boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.workspace_role not null default 'member',
  status public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_members_workspace_user_key unique (workspace_id, user_id),
  constraint workspace_members_left_at check ((status = 'active') = (left_at is null))
);
create unique index workspace_members_one_owner
  on public.workspace_members (workspace_id) where role = 'owner' and status = 'active';
create index workspace_members_user_status_idx on public.workspace_members (user_id, status);
create index workspace_members_invited_by_idx on public.workspace_members (invited_by);

create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.invitation_kind not null,
  email text check (email = lower(email) and char_length(email) <= 254),
  user_id uuid references public.profiles (id) on delete cascade,
  role public.workspace_role not null default 'member' check (role <> 'owner'),
  status public.invitation_status not null default 'pending',
  invited_by uuid references public.profiles (id) on delete set null,
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_invitations_join_request_user check (kind <> 'join_request' or user_id is not null),
  constraint workspace_invitations_email_invite_email check (kind <> 'email_invite' or email is not null)
);
create unique index workspace_invitations_pending_user
  on public.workspace_invitations (workspace_id, user_id) where status = 'pending' and user_id is not null;
create unique index workspace_invitations_pending_email
  on public.workspace_invitations (workspace_id, email) where status = 'pending' and email is not null;
create index workspace_invitations_user_idx on public.workspace_invitations (user_id, status);
create index workspace_invitations_email_idx on public.workspace_invitations (email, status);
create index workspace_invitations_invited_by_idx on public.workspace_invitations (invited_by);
create index workspace_invitations_responded_by_idx on public.workspace_invitations (responded_by);

-- Rate-limit ledger for join-code attempts. Only definer functions touch it.
create table public.workspace_join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  code_tried text not null check (char_length(code_tried) <= 8),
  success boolean not null,
  created_at timestamptz not null default now()
);
create index workspace_join_attempts_user_time_idx on public.workspace_join_attempts (user_id, created_at desc);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  name_normalized text generated always as (lower(btrim(display_name))) stored,
  is_guest boolean generated always as (user_id is null) stored,
  created_by uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint participants_workspace_id_id_key unique (workspace_id, id)
);
create unique index participants_workspace_user_key
  on public.participants (workspace_id, user_id) where user_id is not null;
create index participants_user_idx on public.participants (user_id);
create index participants_created_by_idx on public.participants (created_by);
create index participants_name_trgm_idx
  on public.participants using gin (name_normalized extensions.gin_trgm_ops);

-- Guest contact details, separated so they can have stricter RLS than names.
create table public.participant_contacts (
  participant_id uuid primary key,
  workspace_id uuid not null,
  email text check (email = lower(email) and char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone ~ '^\+?[0-9][0-9 ()-]{5,19}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint participant_contacts_participant_fkey
    foreign key (workspace_id, participant_id) references public.participants (workspace_id, id) on delete cascade,
  constraint participant_contacts_not_empty check (email is not null or phone is not null)
);
create unique index participant_contacts_workspace_email_key
  on public.participant_contacts (workspace_id, email) where email is not null;

create trigger workspaces_set_updated_at before update on public.workspaces
  for each row execute function private.set_updated_at();
create trigger workspace_settings_set_updated_at before update on public.workspace_settings
  for each row execute function private.set_updated_at();
create trigger workspace_members_set_updated_at before update on public.workspace_members
  for each row execute function private.set_updated_at();
create trigger workspace_invitations_set_updated_at before update on public.workspace_invitations
  for each row execute function private.set_updated_at();
create trigger participants_set_updated_at before update on public.participants
  for each row execute function private.set_updated_at();
create trigger participant_contacts_set_updated_at before update on public.participant_contacts
  for each row execute function private.set_updated_at();

create trigger participants_set_created_by before insert on public.participants
  for each row execute function private.set_actor('created_by');

-- New workspace → settings row + owner membership (which in turn creates the owner's participant).
create function private.handle_new_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.workspace_settings (workspace_id) values (new.id);
  insert into public.workspace_members (workspace_id, user_id, role, status)
  values (new.id, new.owner_id, 'owner', 'active');
  return new;
end;
$$;

create trigger workspaces_after_insert after insert on public.workspaces
  for each row execute function private.handle_new_workspace();

-- Active membership ⇒ the user has a (non-archived) participant row in that workspace.
create function private.sync_member_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'active' then
    return new;
  end if;

  update public.participants
     set archived_at = null
   where workspace_id = new.workspace_id and user_id = new.user_id;

  if not found then
    insert into public.participants (workspace_id, user_id, display_name, created_by)
    select new.workspace_id,
           new.user_id,
           left(coalesce(nullif(btrim(p.full_name), ''), nullif(split_part(p.email, '@', 1), ''), 'Member'), 80),
           new.user_id
      from public.profiles p
     where p.id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger workspace_members_sync_participant
  after insert or update of status on public.workspace_members
  for each row execute function private.sync_member_participant();

-- Keep linked participants' names in step with the profile.
create function private.sync_profile_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name <> '' then
    update public.participants set display_name = left(new.full_name, 80) where user_id = new.id;
  end if;
  return new;
end;
$$;

create trigger profiles_sync_participant_name
  after update of full_name on public.profiles
  for each row
  when (old.full_name is distinct from new.full_name)
  execute function private.sync_profile_name();
