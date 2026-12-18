-- Scores per match. The score is stored from team 1 (side_a):
--   {"format": "sets", "sets": [[6,4],[3,6]], "super_tiebreak": [10,8]}
--   {"format": "time", "games": [8,3]}
-- "sets" is two winning sets; a double plays a super tiebreak instead of a
-- third set, a single a full third set. "time" (singles only) counts games
-- until the time is up. The app checks the full tennis rules; the database
-- checks the shape.
--
-- Organisers fill in every score. Once the planning is released, the players
-- of a match can fill in the score of their own match too.
--
-- Only adds columns: existing plannings and matches stay as they are. Saving
-- the planning keeps a score as long as the match keeps its time slot and
-- players.

alter table public.planning_matches
  add column score jsonb,
  add column score_updated_at timestamptz,
  add column score_by uuid references public.profiles (id) on delete set null;

-- True for a score in one of the two shapes above, with whole numbers.
create function public.valid_match_score(p_score jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  p jsonb;
begin
  if jsonb_typeof(p_score) <> 'object' then
    return false;
  end if;
  if p_score ->> 'format' = 'time' then
    p := p_score -> 'games';
    return jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2
      and (p ->> 0)::int between 0 and 99 and (p ->> 1)::int between 0 and 99;
  end if;
  if p_score ->> 'format' <> 'sets' or jsonb_typeof(p_score -> 'sets') <> 'array'
     or jsonb_array_length(p_score -> 'sets') not between 2 and 3 then
    return false;
  end if;
  for p in select * from jsonb_array_elements(p_score -> 'sets') loop
    if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 2
       or (p ->> 0)::int not between 0 and 7 or (p ->> 1)::int not between 0 and 7 then
      return false;
    end if;
  end loop;
  p := p_score -> 'super_tiebreak';
  if p is not null and jsonb_typeof(p) <> 'null' then
    return jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2
      and (p ->> 0)::int between 0 and 99 and (p ->> 1)::int between 0 and 99;
  end if;
  return true;
exception when others then
  return false;
end;
$$;

alter table public.planning_matches
  add constraint planning_matches_score_valid
  check (score is null or public.valid_match_score(score));

-- Fills in (or with p_score null clears) the score of one match.
-- Organisers always; a player of the match once the planning is released.
create function public.set_match_score(
  p_event_id uuid,
  p_slot integer,
  p_sport public.sport,
  p_court integer,
  p_score jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m_row public.planning_matches;
  me uuid := public.current_member_id();
begin
  select * into m_row from public.planning_matches
  where event_id = p_event_id and slot = p_slot and sport = p_sport and court = p_court;
  if not found then
    raise exception 'Wedstrijd niet gevonden';
  end if;
  if not public.is_organiser() and not (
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
$$;

revoke all on function public.valid_match_score(jsonb) from public, anon;
grant execute on function public.valid_match_score(jsonb) to authenticated;
revoke all on function public.set_match_score(uuid, integer, public.sport, integer, jsonb) from public, anon;
grant execute on function public.set_match_score(uuid, integer, public.sport, integer, jsonb) to authenticated;

-- Saving the planning now keeps the scores (same signature, so replaced in
-- place; its grants stay).
create or replace function public.save_event_planning(
  p_event_id uuid,
  p_tennis_slots integer,
  p_padel_slots integer,
  p_tennis_courts integer,
  p_padel_courts integer,
  p_tennis_slot_times jsonb,
  p_padel_slot_times jsonb,
  p_matches jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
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
  if not public.is_organiser() then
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
$$;

