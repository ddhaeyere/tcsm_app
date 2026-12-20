-- Admins per event. The general admins (role admin on the account) manage
-- everything. On an event's registrations a general admin can tick
-- "Beheerder" for a registered member: that member then manages this one
-- event as an admin would (registrations, payments, planning, scores and
-- the event's details), but cannot create or delete events or manage the
-- member list and accounts.

alter table public.registrations
  add column if not exists event_admin boolean not null default false;

-- True for general admins, and for the member whose registration for this
-- event is marked as admin.
create or replace function public.is_event_organiser(p_event_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_organiser() or (
    public.is_approved() and exists (
      select 1
      from public.registrations r
      join public.club_members m on m.id = r.member_id
      where r.event_id = p_event_id and r.event_admin and m.profile_id = auth.uid()
    )
  );
$$;

-- Only general admins mark or unmark an event admin.
create or replace function public.admin_set_event_admin(p_registration_id uuid, p_admin boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_organiser() then
    raise exception 'Alleen de algemene beheerders kunnen beheerders per evenement aanduiden';
  end if;
  update public.registrations set event_admin = p_admin where id = p_registration_id;
  if not found then
    raise exception 'Inschrijving niet gevonden';
  end if;
end;
$$;

-- Events: event admins may change their own event (details, closing the
-- registrations, hiding it); creating and deleting stays with general admins.
drop policy if exists "events: organisers update" on public.events;
create policy "events: organisers update"
  on public.events for update to authenticated
  using (public.is_event_organiser(id))
  with check (public.is_event_organiser(id));

-- The planning before it is released, and who paid: also for event admins.
drop policy if exists "plannings: organisers, or members once released" on public.event_plannings;
create policy "plannings: organisers, or members once released"
  on public.event_plannings for select to authenticated
  using (public.is_event_organiser(event_id) or (released_at is not null and public.is_approved()));

drop policy if exists "planning matches: organisers, or members once released" on public.planning_matches;
create policy "planning matches: organisers, or members once released"
  on public.planning_matches for select to authenticated
  using (
    public.is_event_organiser(event_id)
    or (public.is_approved() and exists (
      select 1 from public.event_plannings p
      where p.event_id = planning_matches.event_id and p.released_at is not null
    ))
  );

drop policy if exists "registration payments: organisers read" on public.registration_payments;
create policy "registration payments: organisers read"
  on public.registration_payments for select to authenticated
  using (exists (
    select 1 from public.registrations r
    where r.id = registration_id and public.is_event_organiser(r.event_id)
  ));

-- The functions below are unchanged, except that the organiser check is now
-- per event.

CREATE OR REPLACE FUNCTION public.assert_may_change_registration(p_registration registrations)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  closes_at timestamptz;
begin
  if public.is_event_organiser(p_registration.event_id) then
    return;
  end if;
  if not public.is_approved() or not (
    coalesce(p_registration.registered_by = auth.uid(), false)
    or coalesce(p_registration.member_id = public.current_member_id(), false)
  ) then
    raise exception 'Je kan alleen je eigen inschrijving of wie jij inschreef aanpassen';
  end if;

  select coalesce(registration_deadline, starts_at) into closes_at
  from public.events where id = p_registration.event_id;
  if now() >= closes_at then
    raise exception 'De inschrijvingen voor dit evenement zijn gesloten';
  end if;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.save_registration(p_event_id uuid, p_member_id uuid, p_tennis boolean, p_padel boolean, p_eats boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  ev public.events;
  existing public.registrations;
  saved uuid;
begin
  if not public.is_approved() then
    raise exception 'Je account is nog niet goedgekeurd';
  end if;

  select * into ev from public.events where id = p_event_id;
  if not found then
    raise exception 'Evenement niet gevonden';
  end if;
  if not exists (select 1 from public.club_members where id = p_member_id) then
    raise exception 'Lid niet gevonden';
  end if;

  if p_tennis and not ev.has_tennis then
    raise exception 'Op dit evenement wordt geen tennis gespeeld';
  end if;
  if p_padel and not ev.has_padel then
    raise exception 'Op dit evenement wordt geen padel gespeeld';
  end if;
  if p_eats and ev.catering is null then
    raise exception 'Op dit evenement kan je niet inschrijven om te eten';
  end if;
  if not (p_tennis or p_padel or p_eats) then
    raise exception 'Kies tennis, padel of eten';
  end if;

  select * into existing from public.registrations
  where event_id = p_event_id and member_id = p_member_id;

  if found then
    perform public.assert_may_change_registration(existing);
    update public.registrations set
      tennis = p_tennis,
      padel = p_padel,
      eats = p_eats,
      -- Staying on keeps your place in line; signing up again goes last.
      tennis_since = case when p_tennis then coalesce(tennis_since, now()) end,
      padel_since = case when p_padel then coalesce(padel_since, now()) end,
      updated_at = now()
    where id = existing.id
    returning id into saved;
  else
    if not public.is_event_organiser(p_event_id)
      and now() >= coalesce(ev.registration_deadline, ev.starts_at) then
      raise exception 'De inschrijvingen voor dit evenement zijn gesloten';
    end if;
    insert into public.registrations (
      event_id, member_id, tennis, padel, eats, tennis_since, padel_since, registered_by
    ) values (
      p_event_id, p_member_id, p_tennis, p_padel, p_eats,
      case when p_tennis then now() end,
      case when p_padel then now() end,
      auth.uid()
    )
    returning id into saved;
  end if;

  return saved;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.save_event_planning(p_event_id uuid, p_tennis_slots integer, p_padel_slots integer, p_tennis_courts integer, p_padel_courts integer, p_tennis_slot_times jsonb, p_padel_slot_times jsonb, p_matches jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m jsonb;
  a uuid[];
  b uuid[];
  max_slot integer;
  max_court integer;
  i integer;
  clash text;
  kept jsonb;
  prev jsonb;
begin
  if not public.is_event_organiser(p_event_id) then
    raise exception 'Alleen beheerders kunnen de planning aanpassen';
  end if;
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Evenement niet gevonden';
  end if;

  for i in 1 .. p_tennis_slots loop
    if coalesce(public.planning_slot_time(p_tennis_slot_times, i, 'end')
          <= public.planning_slot_time(p_tennis_slot_times, i, 'start'), true) then
      raise exception 'Tennis, tijdsslot %: kies een beginuur en een later einduur', i;
    end if;
  end loop;
  for i in 1 .. p_padel_slots loop
    if coalesce(public.planning_slot_time(p_padel_slot_times, i, 'end')
          <= public.planning_slot_time(p_padel_slot_times, i, 'start'), true) then
      raise exception 'Padel, tijdsslot %: kies een beginuur en een later einduur', i;
    end if;
  end loop;

  insert into public.event_plannings (
    event_id, slots, tennis_slots, padel_slots, tennis_courts, padel_courts,
    tennis_slot_times, padel_slot_times, updated_at
  )
  values (
    p_event_id, greatest(p_tennis_slots, p_padel_slots, 1), p_tennis_slots, p_padel_slots,
    p_tennis_courts, p_padel_courts,
    coalesce(p_tennis_slot_times, '[]'), coalesce(p_padel_slot_times, '[]'), now()
  )
  on conflict (event_id) do update
    set slots = excluded.slots,
        tennis_slots = excluded.tennis_slots,
        padel_slots = excluded.padel_slots,
        tennis_courts = excluded.tennis_courts,
        padel_courts = excluded.padel_courts,
        tennis_slot_times = excluded.tennis_slot_times,
        padel_slot_times = excluded.padel_slot_times,
        updated_at = now();

  -- Scores already filled in, to put back on the same match below.
  select coalesce(jsonb_agg(jsonb_build_object(
      'slot', slot, 'sport', sport, 'side_a', to_jsonb(side_a), 'side_b', to_jsonb(side_b),
      'score', score, 'score_updated_at', score_updated_at, 'score_by', score_by)), '[]')
  into kept
  from public.planning_matches
  where event_id = p_event_id and score is not null;

  delete from public.planning_matches where event_id = p_event_id;

  for m in select * from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) loop
    a := array(select jsonb_array_elements_text(coalesce(m -> 'side_a', '[]'::jsonb))::uuid);
    b := array(select jsonb_array_elements_text(coalesce(m -> 'side_b', '[]'::jsonb))::uuid);
    if cardinality(a) = 0 and cardinality(b) = 0 then
      continue;
    end if;
    max_slot := case when m ->> 'sport' = 'tennis' then p_tennis_slots else p_padel_slots end;
    max_court := case when m ->> 'sport' = 'tennis' then p_tennis_courts else p_padel_courts end;
    if (m ->> 'slot')::int > max_slot or (m ->> 'court')::int > max_court then
      raise exception 'Er staat een wedstrijd op een tijdsslot of veld dat niet bestaat';
    end if;
    if exists (
      select 1 from unnest(a || b) as x(member_id)
      where not exists (
        select 1 from public.registrations r
        where r.event_id = p_event_id and r.member_id = x.member_id
      )
    ) then
      raise exception 'Er staat iemand in de planning die niet ingeschreven is';
    end if;
    -- Same time slot, sport and players (in the same order): keep the score,
    -- also when the match moved to another court.
    select k into prev
    from jsonb_array_elements(kept) as k
    where (k ->> 'slot')::int = (m ->> 'slot')::int
      and k ->> 'sport' = m ->> 'sport'
      and k -> 'side_a' = to_jsonb(a)
      and k -> 'side_b' = to_jsonb(b)
    limit 1;
    insert into public.planning_matches (
      event_id, slot, sport, court, side_a, side_b, score, score_updated_at, score_by
    )
    values (
      p_event_id, (m ->> 'slot')::int, (m ->> 'sport')::public.sport, (m ->> 'court')::int, a, b,
      prev -> 'score', (prev ->> 'score_updated_at')::timestamptz, (prev ->> 'score_by')::uuid
    );
  end loop;

  -- Nobody on two courts at once: the same person twice in one match, or in
  -- two matches whose times overlap, over tennis and padel together.
  with played as (
    select pm.id, x.member_id,
      public.planning_slot_time(
        case pm.sport when 'tennis' then p_tennis_slot_times else p_padel_slot_times end,
        pm.slot, 'start') as starts,
      public.planning_slot_time(
        case pm.sport when 'tennis' then p_tennis_slot_times else p_padel_slot_times end,
        pm.slot, 'end') as ends
    from public.planning_matches pm
    cross join lateral unnest(pm.side_a || pm.side_b) with ordinality as x(member_id, n)
    where pm.event_id = p_event_id
  ),
  numbered as (
    select row_number() over () as k, * from played
  )
  select coalesce(cm.full_name, 'Iemand') into clash
  from numbered p1
  join numbered p2 on p1.member_id = p2.member_id and p1.k < p2.k
  left join public.club_members cm on cm.id = p1.member_id
  where p1.id = p2.id or (p1.starts < p2.ends and p2.starts < p1.ends)
  limit 1;

  if clash is not null then
    raise exception '% staat op twee terreinen tegelijk', clash;
  end if;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.set_event_planning_released(p_event_id uuid, p_released boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_event_organiser(p_event_id) then
    raise exception 'Alleen beheerders kunnen de planning vrijgeven';
  end if;
  update public.event_plannings
  set released_at = case when p_released then now() else null end
  where event_id = p_event_id;
  if not found then
    raise exception 'Sla eerst een planning op';
  end if;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.set_match_score(p_event_id uuid, p_slot integer, p_sport sport, p_court integer, p_score jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m_row public.planning_matches;
  me uuid := public.current_member_id();
begin
  select * into m_row from public.planning_matches
  where event_id = p_event_id and slot = p_slot and sport = p_sport and court = p_court;
  if not found then
    raise exception 'Wedstrijd niet gevonden';
  end if;
  if not public.is_event_organiser(p_event_id) and not (
    public.is_approved()
    and me is not null
    and me = any (m_row.side_a || m_row.side_b)
    and exists (
      select 1 from public.event_plannings p
      where p.event_id = p_event_id and p.released_at is not null
    )
  ) then
    raise exception 'Je kan enkel de score van je eigen wedstrijden invullen';
  end if;
  if p_score is not null and jsonb_typeof(p_score) <> 'null' and not public.valid_match_score(p_score) then
    raise exception 'Deze score kan niet';
  end if;
  update public.planning_matches
  set score = nullif(p_score, 'null'::jsonb),
      score_updated_at = case when nullif(p_score, 'null'::jsonb) is null then null else now() end,
      score_by = case when nullif(p_score, 'null'::jsonb) is null then null else auth.uid() end
  where id = m_row.id;
end;
$function$

;

create or replace function public.set_registration_paid(p_registration_id uuid, p_paid boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.registrations r
    where r.id = p_registration_id and public.is_event_organiser(r.event_id)
  ) then
    raise exception 'Alleen beheerders kunnen de betaling aanduiden';
  end if;
  if p_paid then
    insert into public.registration_payments (registration_id, marked_by)
    values (p_registration_id, auth.uid())
    on conflict (registration_id) do nothing;
  else
    delete from public.registration_payments where registration_id = p_registration_id;
  end if;
end;
$$;

revoke execute on function
  public.is_event_organiser(uuid),
  public.admin_set_event_admin(uuid, boolean)
from public, anon;

grant execute on function
  public.is_event_organiser(uuid),
  public.admin_set_event_admin(uuid, boolean)
to authenticated;
