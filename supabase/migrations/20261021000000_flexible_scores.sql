-- Scores more freely: events last one day or evening and are often played on
-- time, so a score no longer has to be a finished tennis match. 6-4 0-3 or
-- 7-7 can be saved. A double has room for two sets and a super tiebreak, a
-- single for three sets; nothing has to be complete. A new score always
-- names its winner, "a" (team 1) or "b" (team 2):
--   {"format": "sets", "sets": [[6,4],[0,3]], "super_tiebreak": null, "winner": "a"}
--
-- Existing scores stay valid as they are (also the older "time" scores and
-- scores without a winner). Only replaces two functions, with the same
-- signatures, so their grants stay.

-- True for a score in a valid shape: at most three sets of 0 to 99 games,
-- an optional super tiebreak of 0 to 99 points, an optional winner "a" or
-- "b". The older shape {"format": "time", "games": [8,3]} stays valid too.
create or replace function public.valid_match_score(p_score jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  p jsonb;
begin
  if jsonb_typeof(p_score) <> 'object' then
    return false;
  end if;
  p := p_score -> 'winner';
  if p is not null and jsonb_typeof(p) <> 'null' and p_score ->> 'winner' not in ('a', 'b') then
    return false;
  end if;
  if p_score ->> 'format' = 'time' then
    p := p_score -> 'games';
    return jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2
      and (p ->> 0)::int between 0 and 99 and (p ->> 1)::int between 0 and 99;
  end if;
  if p_score ->> 'format' <> 'sets' or jsonb_typeof(p_score -> 'sets') <> 'array'
     or jsonb_array_length(p_score -> 'sets') > 3 then
    return false;
  end if;
  for p in select * from jsonb_array_elements(p_score -> 'sets') loop
    if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 2
       or (p ->> 0)::int not between 0 and 99 or (p ->> 1)::int not between 0 and 99 then
      return false;
    end if;
  end loop;
  p := p_score -> 'super_tiebreak';
  if p is not null and jsonb_typeof(p) <> 'null' then
    return jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2
      and (p ->> 0)::int between 0 and 99 and (p ->> 1)::int between 0 and 99;
  end if;
  return jsonb_array_length(p_score -> 'sets') > 0;
exception when others then
  return false;
end;
$$;

-- Fills in (or with p_score null clears) the score of one match.
-- Organisers of the event always; a player of the match once the planning is released.
-- A new score has to name its winner.
create or replace function public.set_match_score(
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
  if p_score is not null and jsonb_typeof(p_score) <> 'null' then
    if not public.valid_match_score(p_score) then
      raise exception 'Deze score kan niet';
    end if;
    if coalesce(p_score ->> 'winner', '') not in ('a', 'b') then
      raise exception 'Duid de winnaar aan';
    end if;
  end if;
  update public.planning_matches
  set score = nullif(p_score, 'null'::jsonb),
      score_updated_at = case when nullif(p_score, 'null'::jsonb) is null then null else now() end,
      score_by = case when nullif(p_score, 'null'::jsonb) is null then null else auth.uid() end
  where id = m_row.id;
end;
$$;
