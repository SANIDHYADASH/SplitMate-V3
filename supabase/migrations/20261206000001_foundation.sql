-- SplitMate 0001 · schemas, extensions, enums, shared trigger functions
-- Apply migrations in filename order, each exactly once (Supabase → SQL Editor).

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- Helper functions used by RLS live here; this schema is NOT exposed through the Data API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
alter default privileges in schema private revoke execute on functions from public;

create type public.workspace_role as enum ('owner', 'admin', 'member');
create type public.member_status as enum ('active', 'left', 'removed');
create type public.split_method as enum ('equal', 'exact', 'percentage', 'shares', 'adjustment');
create type public.budget_scope as enum ('workspace', 'personal');
create type public.budget_period as enum ('weekly', 'monthly', 'yearly', 'custom');
create type public.invitation_kind as enum ('email_invite', 'join_request');
create type public.invitation_status as enum ('pending', 'accepted', 'declined', 'revoked', 'expired');
create type public.notification_type as enum (
  'member_joined',
  'member_left',
  'role_changed',
  'join_request',
  'invitation',
  'expense_created',
  'expense_on_behalf',
  'expense_updated',
  'expense_deleted',
  'budget_threshold',
  'budget_exceeded',
  'settlement_recorded',
  'workspace_updated'
);

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- BEFORE INSERT: stamps the column named in TG_ARGV[0] with the calling user (ignores client input).
create function private.set_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], v_uid));
  end if;
  return new;
end;
$$;

-- Casts text to uuid, returning null instead of raising (used on storage paths).
create function private.try_uuid(value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return value::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;
grant execute on function private.try_uuid(text) to authenticated;
