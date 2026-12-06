-- SplitMate 0002 · reference data and user profiles

create table public.currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  symbol text not null,
  locale text not null,
  sort_order smallint not null default 100
);

-- Display only (D1): every amount uses a fixed 2-decimal scale regardless of currency.
insert into public.currencies (code, name, symbol, locale, sort_order) values
  ('INR', 'Indian Rupee', '₹', 'en-IN', 1),
  ('USD', 'US Dollar', '$', 'en-US', 2),
  ('EUR', 'Euro', '€', 'en-IE', 3),
  ('GBP', 'British Pound', '£', 'en-GB', 4),
  ('AED', 'UAE Dirham', 'AED', 'en-AE', 5),
  ('SGD', 'Singapore Dollar', 'S$', 'en-SG', 6),
  ('AUD', 'Australian Dollar', 'A$', 'en-AU', 7),
  ('CAD', 'Canadian Dollar', 'C$', 'en-CA', 8),
  ('NZD', 'New Zealand Dollar', 'NZ$', 'en-NZ', 9),
  ('CHF', 'Swiss Franc', 'CHF', 'de-CH', 10),
  ('SAR', 'Saudi Riyal', 'SAR', 'en-SA', 11),
  ('NPR', 'Nepalese Rupee', 'Rs', 'en-NP', 12),
  ('LKR', 'Sri Lankan Rupee', 'Rs', 'en-LK', 13),
  ('BDT', 'Bangladeshi Taka', '৳', 'en-BD', 14),
  ('MYR', 'Malaysian Ringgit', 'RM', 'en-MY', 15),
  ('THB', 'Thai Baht', '฿', 'th-TH', 16),
  ('ZAR', 'South African Rand', 'R', 'en-ZA', 17);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  full_name text not null default '' check (char_length(full_name) <= 100),
  avatar_path text check (char_length(avatar_path) <= 300 and avatar_path like id::text || '/%'),
  preferred_currency text not null default 'INR' references public.currencies (code),
  time_zone text not null default 'Asia/Kolkata' check (char_length(time_zone) between 1 and 64),
  date_format text not null default 'dd MMM yyyy'
    check (date_format in ('dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd', 'dd MMM yyyy')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (email) where email <> '';
create index profiles_preferred_currency_idx on public.profiles (preferred_currency);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create function private.validate_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names t where t.name = new.time_zone) then
    raise exception 'Unknown time zone: %', new.time_zone using errcode = '22023';
  end if;
  new.full_name := btrim(new.full_name);
  return new;
end;
$$;

create trigger profiles_validate
  before insert or update of time_zone, full_name on public.profiles
  for each row execute function private.validate_profile();

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
        split_part(coalesce(new.email, ''), '@', 1)
      ),
      100
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(coalesce(new.email, '')) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

-- Users who registered before this migration.
insert into public.profiles (id, email, full_name)
select
  u.id,
  lower(coalesce(u.email, '')),
  left(
    coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      split_part(coalesce(u.email, ''), '@', 1)
    ),
    100
  )
from auth.users u
on conflict (id) do nothing;
