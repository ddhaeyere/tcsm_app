import { TIME_ZONE } from "./format";
import { courtLabel, slotLabel, sportSetup } from "./planning";
import { SPORTS, offersSport, sportLists } from "./registrations";
import { isDoubles, matchWinner, scoreLabel } from "./score";
import type { ClubEvent, EventPlanning, PlanningMatch, Sport } from "./types";

// The year of an event on the Brussels clock.
export function eventYear(startsAt: string): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, year: "numeric" }).format(new Date(startsAt)),
  );
}

export interface StatsMatch extends PlanningMatch {
  event_id: string;
}

export interface StatsPerson {
  id: string;
  full_name: string;
  first_name: string;
  last_name: string;
}

// Everything the stats page needs, loaded once. Only matches of released
// plannings count, so every member sees the same numbers.
export interface StatsData {
  events: ClubEvent[];
  plannings: EventPlanning[];
  matches: StatsMatch[];
  people: StatsPerson[];
  now: number;
}

// A match counts as played once both sides have players.
function played(m: PlanningMatch): boolean {
  return m.side_a.length > 0 && m.side_b.length > 0;
}

function started(event: ClubEvent, now: number): boolean {
  return Date.parse(event.starts_at) <= now;
}

// Who took part in an event: played a sport (not as reserve), ate along, or
// stood in a match of the planning.
function participants(event: ClubEvent, matches: StatsMatch[]): Set<string> {
  const ids = new Set<string>();
  for (const sport of SPORTS)
    if (offersSport(event, sport))
      for (const r of sportLists(event, sport).players) ids.add(r.member_id);
  for (const r of event.registrations) if (r.eats) ids.add(r.member_id);
  for (const m of matches) if (played(m)) for (const id of [...m.side_a, ...m.side_b]) ids.add(id);
  return ids;
}

export interface RankRow {
  member_id: string;
  name: string;
  value: number;
  // Matches won, for the matches list.
  wins?: number;
  // 1 for the first; equal values share a place.
  place: number;
}

function ranked(rows: Omit<RankRow, "place">[], limit: number): RankRow[] {
  const sorted = rows
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || (b.wins ?? 0) - (a.wins ?? 0) || a.name.localeCompare(b.name, "nl"));
  const out: RankRow[] = [];
  for (const [i, r] of sorted.entries()) {
    const prev = out[i - 1];
    const place = prev && prev.value === r.value && (prev.wins ?? 0) === (r.wins ?? 0) ? prev.place : i + 1;
    if (place > limit) break;
    out.push({ ...r, place });
  }
  return out;
}

export interface EventCount {
  id: string;
  title: string;
  starts_at: string;
  upcoming: boolean;
  registrations: number;
  tennis: number;
  padel: number;
  eats: number;
}

export interface YearStats {
  events: number;
  participants: number;
  matches: number;
  mostEvents: RankRow[];
  mostMatches: RankRow[];
  byRegistrations: EventCount[];
}

const TOP = 10;

// The overview of one year, or of every year with year null.
export function yearStats(data: StatsData, year: number | null): YearStats {
  const names = new Map(data.people.map((p) => [p.id, p.full_name]));
  const name = (id: string) => names.get(id) ?? "Onbekend";
  const events = data.events.filter((e) => year === null || eventYear(e.starts_at) === year);
  const matchesOf = groupMatches(data.matches);

  const attended = new Map<string, number>();
  const matchCount = new Map<string, number>();
  const wins = new Map<string, number>();
  const everyone = new Set<string>();
  let matchTotal = 0;
  let held = 0;

  for (const event of events) {
    if (!started(event, data.now)) continue;
    held++;
    const own = matchesOf.get(event.id) ?? [];
    for (const id of participants(event, own)) {
      attended.set(id, (attended.get(id) ?? 0) + 1);
      everyone.add(id);
    }
    for (const m of own) {
      if (!played(m)) continue;
      matchTotal++;
      const winner = matchWinner(m.score);
      for (const [side, ids] of [["a", m.side_a], ["b", m.side_b]] as const)
        for (const id of ids) {
          matchCount.set(id, (matchCount.get(id) ?? 0) + 1);
          if (winner === side) wins.set(id, (wins.get(id) ?? 0) + 1);
        }
    }
  }

  return {
    events: held,
    participants: everyone.size,
    matches: matchTotal,
    mostEvents: ranked(
      [...attended].map(([id, value]) => ({ member_id: id, name: name(id), value })),
      TOP,
    ),
    mostMatches: ranked(
      [...matchCount].map(([id, value]) => ({ member_id: id, name: name(id), value, wins: wins.get(id) ?? 0 })),
      TOP,
    ),
    byRegistrations: events
      .map((e) => ({
        id: e.id,
        title: e.title,
        starts_at: e.starts_at,
        upcoming: !started(e, data.now),
        registrations: e.registrations.length,
        tennis: e.registrations.filter((r) => r.tennis).length,
        padel: e.registrations.filter((r) => r.padel).length,
        eats: e.registrations.filter((r) => r.eats).length,
      }))
      .filter((e) => e.registrations > 0)
      .sort((a, b) => b.registrations - a.registrations || Date.parse(b.starts_at) - Date.parse(a.starts_at)),
  };
}

function groupMatches(matches: StatsMatch[]): Map<string, StatsMatch[]> {
  const out = new Map<string, StatsMatch[]>();
  for (const m of matches) {
    const list = out.get(m.event_id) ?? [];
    list.push(m);
    out.set(m.event_id, list);
  }
  return out;
}

// One match of a player, ready to show.
export interface HistoryMatch {
  key: string;
  sport: Sport;
  when: string;
  kind: string;
  partners: string[];
  opponents: string[];
  // Seen from the player.
  score: string | null;
  result: "won" | "lost" | null;
}

// One event of a player.
export interface HistoryEvent {
  id: string;
  title: string;
  starts_at: string;
  year: number;
  upcoming: boolean;
  // "Tennis · Padel (reserve) · Eten"
  took_part: string;
  matches: HistoryMatch[];
}

// Per member: the events they registered for or played in, newest first.
export function playerHistories(data: StatsData): Record<string, HistoryEvent[]> {
  const names = new Map(data.people.map((p) => [p.id, p.full_name]));
  const name = (id: string) => names.get(id) ?? "Onbekend";
  const plannings = new Map(data.plannings.map((p) => [p.event_id, p]));
  const matchesOf = groupMatches(data.matches);
  const out: Record<string, HistoryEvent[]> = {};

  const events = [...data.events].sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  for (const event of events) {
    const planning = plannings.get(event.id);
    const own = (matchesOf.get(event.id) ?? []).filter(played);
    const reserves = new Map<Sport, Set<string>>(
      SPORTS.map((s) => [s, new Set(offersSport(event, s) ? sportLists(event, s).reserves.map((r) => r.member_id) : [])]),
    );
    const ids = new Set([
      ...event.registrations.map((r) => r.member_id),
      ...own.flatMap((m) => [...m.side_a, ...m.side_b]),
    ]);
    for (const id of ids) {
      const reg = event.registrations.find((r) => r.member_id === id);
      const parts: string[] = [];
      if (reg?.tennis) parts.push(reserves.get("tennis")!.has(id) ? "Tennis (reserve)" : "Tennis");
      if (reg?.padel) parts.push(reserves.get("padel")!.has(id) ? "Padel (reserve)" : "Padel");
      if (reg?.eats) parts.push(event.catering ?? "Eten");

      const matches = own
        .filter((m) => m.side_a.includes(id) || m.side_b.includes(id))
        .sort(
          (a, b) =>
            SPORTS.indexOf(a.sport) - SPORTS.indexOf(b.sport) || a.slot - b.slot || a.court - b.court,
        )
        .map((m): HistoryMatch => {
          const onA = m.side_a.includes(id);
          const mine = onA ? m.side_a : m.side_b;
          const theirs = onA ? m.side_b : m.side_a;
          const winner = matchWinner(m.score);
          return {
            key: `${m.sport}-${m.slot}-${m.court}`,
            sport: m.sport,
            when: planning ? slotLabel(sportSetup(planning, m.sport).times, m.slot) : `Ronde ${m.slot}`,
            kind: `${isDoubles(m) ? "dubbel" : "enkel"} · ${courtLabel(m.sport, m.court)}`,
            partners: mine.filter((x) => x !== id).map(name),
            opponents: theirs.map(name),
            score: m.score ? scoreLabel(m.score, !onA) : null,
            result:
              winner === "a" || winner === "b" ? ((winner === "a") === onA ? "won" : "lost") : null,
          };
        });

      (out[id] ??= []).push({
        id: event.id,
        title: event.title,
        starts_at: event.starts_at,
        year: eventYear(event.starts_at),
        upcoming: !started(event, data.now),
        took_part: parts.join(" · "),
        matches,
      });
    }
  }
  return out;
}
