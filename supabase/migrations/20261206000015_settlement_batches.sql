-- SplitMate 0015 · record several settlements at once

-- Several payers → one receiver, or one payer → several receivers. All rows commit together and the
-- people involved get one grouped notification instead of one per payment.
create function public.record_settlements(p_workspace_id uuid, p_settlements jsonb)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := '{}';
  v_item jsonb;
  v_froms uuid[];
  v_tos uuid[];
  v_pairs integer;
  v_min bigint;
  v_max bigint;
  v_total bigint;
  v_many_payers boolean;
  v_many text;
  v_one text;
  v_amount text;
begin
  perform private.require_uid();
  perform private.require_permission(p_workspace_id, 'record_settlements');
  if p_settlements is null or jsonb_typeof(p_settlements) <> 'array'
     or jsonb_array_length(p_settlements) not between 1 and 50 then
    raise exception 'Record between 1 and 50 payments at a time.' using errcode = 'P0001';
  end if;

  for v_item in select e.value from jsonb_array_elements(p_settlements) as e loop
    v_ids := v_ids || private.save_settlement(p_workspace_id, null, v_item);
  end loop;

  select array_agg(distinct s.from_participant_id), array_agg(distinct s.to_participant_id),
         count(distinct (s.from_participant_id, s.to_participant_id)),
         min(s.amount_minor), max(s.amount_minor), sum(s.amount_minor)
    into v_froms, v_tos, v_pairs, v_min, v_max, v_total
    from public.settlements s
   where s.id = any(v_ids);
  if cardinality(v_froms) > 1 and cardinality(v_tos) > 1 then
    raise exception 'Choose one payer or one receiver when recording several payments.' using errcode = 'P0001';
  end if;
  if v_pairs < cardinality(v_ids) then
    raise exception 'Each person can be chosen only once.' using errcode = 'P0001';
  end if;

  if cardinality(v_ids) = 1 then
    perform private.notify_settlement(v_ids[1], 'recorded');
    return v_ids;
  end if;

  v_many_payers := cardinality(v_froms) > 1;
  select string_agg(p.display_name, ', ' order by p.display_name) into v_many
    from public.participants p
   where p.id = any(case when v_many_payers then v_froms else v_tos end);
  select p.display_name into v_one
    from public.participants p
   where p.id = (case when v_many_payers then v_tos[1] else v_froms[1] end);
  v_amount := case
    when v_min = v_max then private.format_minor(p_workspace_id, v_min) || ' each'
    else private.format_minor(p_workspace_id, v_total) || ' in total'
  end;

  perform private.notify(
    private.participant_users(p_workspace_id, v_froms || v_tos),
    p_workspace_id, 'settlement_recorded',
    private.display_name(auth.uid()) || ' recorded ' || cardinality(v_ids) || ' settlements',
    case when v_many_payers then v_many || ' paid ' || v_one else v_one || ' paid ' || v_many end
      || ' ' || v_amount,
    '/w/' || p_workspace_id || '/settlements',
    jsonb_build_object('settlement_ids', to_jsonb(v_ids))
  );
  return v_ids;
end;
$$;

revoke execute on function public.record_settlements(uuid, jsonb) from public, anon;
grant execute on function public.record_settlements(uuid, jsonb) to authenticated;
