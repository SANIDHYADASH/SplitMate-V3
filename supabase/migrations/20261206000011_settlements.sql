-- SplitMate 0011 · balances and settlements
--
-- Conventions as in 0009/0010. Balances exclude deleted expenses and voided settlements.
--   net = paid − owed + sent − received   (net > 0: others owe this person; Σ net = 0)
-- Pairwise: every split participant owes the payer their share; a settlement A→B is B owing A
-- back. Both are netted per pair.

-- ───────────────────────── balances ─────────────────────────

create function public.workspace_balances(p_workspace_id uuid)
returns table (
  participant_id uuid,
  paid_minor bigint,
  owed_minor bigint,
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
    select e.paid_by_participant_id as pid, sum(e.amount_minor) as amt
      from public.expenses e
     where e.workspace_id = p_workspace_id and e.deleted_at is null
     group by 1
  ), owed as (
    select s.participant_id as pid, sum(s.share_minor) as amt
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
         coalesce(sent.amt, 0)::bigint,
         coalesce(received.amt, 0)::bigint,
         (coalesce(paid.amt, 0) - coalesce(owed.amt, 0) + coalesce(sent.amt, 0) - coalesce(received.amt, 0))::bigint
    from public.participants p
    left join paid on paid.pid = p.id
    left join owed on owed.pid = p.id
    left join sent on sent.pid = p.id
    left join received on received.pid = p.id
   where p.workspace_id = p_workspace_id
   order by p.name_normalized, p.id;
end;
$$;

-- Who owes whom, netted per pair (each pair appears once, in the direction of the debt).
create function public.pairwise_balances(p_workspace_id uuid)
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
    select s.participant_id as debtor, e.paid_by_participant_id as creditor, s.share_minor as amt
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

-- The caller's net balance in each workspace they are an active member of (dashboard).
create function public.my_workspace_balances()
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
           coalesce((select sum(e.amount_minor) from public.expenses e
                      where e.paid_by_participant_id = mine.id and e.deleted_at is null), 0)
           - coalesce((select sum(s.share_minor) from public.expense_splits s
                         join public.expenses e on e.id = s.expense_id
                        where s.participant_id = mine.id and e.deleted_at is null), 0)
           + coalesce((select sum(st.amount_minor) from public.settlements st
                        where st.from_participant_id = mine.id and st.deleted_at is null), 0)
           - coalesce((select sum(st.amount_minor) from public.settlements st
                        where st.to_participant_id = mine.id and st.deleted_at is null), 0)
         )::bigint
    from mine;
$$;

-- ───────────────────────── settlement writes ─────────────────────────

-- Validates the payload and writes the settlement. p_settlement_id null → create.
-- Archived participants are allowed: settling up with them is how their balance gets cleared.
create function private.save_settlement(p_workspace_id uuid, p_settlement_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.settlements;
  v_from uuid;
  v_to uuid;
  v_amount bigint;
  v_date_text text;
  v_date date;
  v_method_text text;
  v_method uuid;
  v_method_archived timestamptz;
  v_notes text;
  v_id uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid settlement.' using errcode = 'P0001';
  end if;
  if p_settlement_id is not null then
    select * into v_old from public.settlements s where s.id = p_settlement_id;
  end if;

  v_from := private.try_uuid(p_payload ->> 'from_participant_id');
  v_to := private.try_uuid(p_payload ->> 'to_participant_id');
  if v_from is null
     or not exists (select 1 from public.participants p where p.id = v_from and p.workspace_id = p_workspace_id) then
    raise exception 'Choose who paid.' using errcode = 'P0001';
  end if;
  if v_to is null
     or not exists (select 1 from public.participants p where p.id = v_to and p.workspace_id = p_workspace_id) then
    raise exception 'Choose who received the money.' using errcode = 'P0001';
  end if;
  if v_from = v_to then
    raise exception 'The payer and the receiver must be different people.' using errcode = 'P0001';
  end if;

  v_amount := private.jsonb_int(p_payload, 'amount_minor');
  if v_amount is null or v_amount < 1 then
    raise exception 'Enter an amount greater than zero.' using errcode = 'P0001';
  end if;

  v_date_text := p_payload ->> 'settled_on';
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

  v_notes := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  if char_length(v_notes) > 500 then
    raise exception 'Notes must be at most 500 characters.' using errcode = 'P0001';
  end if;

  if p_settlement_id is null then
    insert into public.settlements (
      workspace_id, from_participant_id, to_participant_id, amount_minor, settled_on,
      payment_method_id, notes, updated_by
    ) values (p_workspace_id, v_from, v_to, v_amount, v_date, v_method, v_notes, v_uid)
    returning id into v_id;
  else
    v_id := p_settlement_id;
    update public.settlements s
       set from_participant_id = v_from,
           to_participant_id = v_to,
           amount_minor = v_amount,
           settled_on = v_date,
           payment_method_id = v_method,
           notes = v_notes,
           updated_by = v_uid
     where s.id = v_id;
  end if;
  return v_id;
end;
$$;

-- Active-member users behind the given participants, except the caller.
create function private.participant_users(p_workspace_id uuid, p_participants uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.user_id), '{}')
    from public.participants p
    join public.workspace_members m
      on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.status = 'active'
   where p.workspace_id = p_workspace_id
     and p.id = any(p_participants)
     and p.user_id is distinct from auth.uid();
$$;

create function private.notify_settlement(p_settlement_id uuid, p_verb text, p_extra_participants uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.settlements;
  v_from text;
  v_to text;
begin
  select * into v_s from public.settlements s where s.id = p_settlement_id;
  select p.display_name into v_from from public.participants p where p.id = v_s.from_participant_id;
  select p.display_name into v_to from public.participants p where p.id = v_s.to_participant_id;
  perform private.notify(
    private.participant_users(
      v_s.workspace_id, array[v_s.from_participant_id, v_s.to_participant_id] || p_extra_participants
    ),
    v_s.workspace_id, 'settlement_recorded',
    private.display_name(auth.uid()) || ' ' || p_verb || ' a settlement',
    v_from || ' paid ' || v_to || ' ' || private.format_minor(v_s.workspace_id, v_s.amount_minor),
    '/w/' || v_s.workspace_id || '/settlements',
    jsonb_build_object('settlement_id', p_settlement_id)
  );
end;
$$;

create function public.record_settlement(p_workspace_id uuid, p_settlement jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_uid();
  perform private.require_permission(p_workspace_id, 'record_settlements');
  v_id := private.save_settlement(p_workspace_id, null, p_settlement);
  perform private.notify_settlement(v_id, 'recorded');
  return v_id;
end;
$$;

-- Admins, or the recorder while members may record settlements. Locks the row.
create function private.require_settlement_editor(p_settlement_id uuid)
returns public.settlements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.settlements;
begin
  select * into v_s from public.settlements s where s.id = p_settlement_id for update;
  if not found or not private.is_member(v_s.workspace_id) then
    raise exception 'Settlement not found.' using errcode = 'P0001';
  end if;
  if not (
    private.has_permission(v_s.workspace_id, 'admin')
    or (v_s.recorded_by = auth.uid() and private.has_permission(v_s.workspace_id, 'record_settlements'))
  ) then
    perform private.require_permission(v_s.workspace_id, 'admin');
  end if;
  return v_s;
end;
$$;

create function public.update_settlement(
  p_settlement_id uuid,
  p_settlement jsonb,
  p_expected_updated_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.settlements;
begin
  perform private.require_uid();
  v_s := private.require_settlement_editor(p_settlement_id);
  if v_s.deleted_at is not null then
    raise exception 'This settlement is voided. Restore it before editing.' using errcode = 'P0001';
  end if;
  if p_expected_updated_at is not null and v_s.updated_at <> p_expected_updated_at then
    raise exception 'Someone else changed this settlement while you were editing. Reload to see the latest version.'
      using errcode = 'P0001';
  end if;
  perform private.save_settlement(v_s.workspace_id, p_settlement_id, p_settlement);
  perform private.notify_settlement(p_settlement_id, 'updated', array[v_s.from_participant_id, v_s.to_participant_id]);
end;
$$;

create function public.void_settlement(p_settlement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_s public.settlements;
begin
  v_s := private.require_settlement_editor(p_settlement_id);
  if v_s.deleted_at is not null then
    raise exception 'This settlement is already voided.' using errcode = 'P0001';
  end if;
  update public.settlements s
     set deleted_at = now(), deleted_by = v_uid, updated_by = v_uid
   where s.id = p_settlement_id;
  perform private.notify_settlement(p_settlement_id, 'voided');
end;
$$;

create function public.restore_settlement(p_settlement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_s public.settlements;
begin
  v_s := private.require_settlement_editor(p_settlement_id);
  if v_s.deleted_at is null then
    raise exception 'This settlement is not voided.' using errcode = 'P0001';
  end if;
  update public.settlements s
     set deleted_at = null, deleted_by = null, updated_by = v_uid
   where s.id = p_settlement_id;
  perform private.notify_settlement(p_settlement_id, 'restored');
end;
$$;

-- ───────────────────────── privileges ─────────────────────────

revoke execute on function
  public.workspace_balances(uuid),
  public.pairwise_balances(uuid),
  public.my_workspace_balances(),
  public.record_settlement(uuid, jsonb),
  public.update_settlement(uuid, jsonb, timestamptz),
  public.void_settlement(uuid),
  public.restore_settlement(uuid)
from public, anon;

grant execute on function
  public.workspace_balances(uuid),
  public.pairwise_balances(uuid),
  public.my_workspace_balances(),
  public.record_settlement(uuid, jsonb),
  public.update_settlement(uuid, jsonb, timestamptz),
  public.void_settlement(uuid),
  public.restore_settlement(uuid)
to authenticated;
