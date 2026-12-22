import type { Metadata } from "next";
import Link from "next/link";
import { PlayerHistory } from "@/components/player-history";
import { Badge, Card, PageTitle } from "@/components/ui";
import { requireApprovedProfile } from "@/lib/auth";
import { formatDay, hoursAgo, plural } from "@/lib/format";
import { eventYear, playerHistories, yearStats, type RankRow, type StatsData } from "@/lib/stats";
import { createClient } from "@/lib/supabase/server";
import { EVENT_SELECT, type ClubEvent, type EventPlanning, type PlanningMatch } from "@/lib/types";

export const metadata: Metadata = { title: "Stats" };

export default async function StatsPage({ searchParams }: PageProps<"/stats">) {
  await requireApprovedProfile();
  const { jaar, speler } = await searchParams;
  const supabase = await createClient();

  const [{ data: eventRows }, { data: planningRows }, { data: matchRows }, { data: peopleRows }] =
    await Promise.all([
      supabase.from("events").select(EVENT_SELECT).order("starts_at"),
      supabase
        .from("event_plannings")
        .select("event_id, tennis_slots, padel_slots, tennis_courts, padel_courts, tennis_slot_times, padel_slot_times, released_at, updated_at")
        .not("released_at", "is", null),
      supabase.from("planning_matches").select("event_id, slot, sport, court, side_a, side_b, score"),
      supabase.from("club_members").select("id, full_name, first_name, last_name").order("last_name").order("first_name"),
    ]);

  const plannings = (planningRows ?? []) as EventPlanning[];
  // Organisers can also read plannings that are not released yet; those
  // don't count, so everyone sees the same numbers.
  const released = new Set(plannings.map((p) => p.event_id));
  const data: StatsData = {
    events: (eventRows ?? []) as unknown as ClubEvent[],
    plannings,
    matches: ((matchRows ?? []) as (PlanningMatch & { event_id: string })[]).filter((m) =>
      released.has(m.event_id),
    ),
    people: peopleRows ?? [],
    now: hoursAgo(0).getTime(),
  };

  const thisYear = eventYear(new Date(data.now).toISOString());
  const years = [...new Set([thisYear, ...data.events.map((e) => eventYear(e.starts_at))])].sort((a, b) => b - a);
  const chosen = jaar === "alle" ? null : years.includes(Number(jaar)) ? Number(jaar) : thisYear;
  const stats = yearStats(data, chosen);
  const yearHref = (y: number | null) => (y === thisYear ? "/stats" : `/stats?jaar=${y ?? "alle"}`);

  const histories = playerHistories(data);
  const people = data.people.filter((p) => histories[p.id]);
  const initial = typeof speler === "string" && histories[speler] ? speler : null;
  const playerHref = (id: string) =>
    `/stats?${new URLSearchParams({ ...(chosen === thisYear ? {} : { jaar: String(chosen ?? "alle") }), speler: id })}#speler`;

  return (
    <>
      <PageTitle sub="Wie het vaakst meedoet, wie het meest speelt en welk evenement het drukst was.">
        Stats
      </PageTitle>

      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Jaar">
        {[...years, null].map((y) => (
          <Link
            key={y ?? "alle"}
            href={yearHref(y)}
            scroll={false}
            aria-current={chosen === y ? "page" : undefined}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              chosen === y ? "bg-club-700 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            {y ?? "Alle jaren"}
          </Link>
        ))}
      </nav>

      <div className="mb-4 grid grid-cols-3 gap-2">
        <Tile value={stats.events} label={stats.events === 1 ? "evenement" : "evenementen"} />
        <Tile value={stats.participants} label="deelnemers" />
        <Tile value={stats.matches} label={stats.matches === 1 ? "wedstrijd" : "wedstrijden"} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-semibold text-stone-900">Meeste evenementen</h2>
          <RankList
            rows={stats.mostEvents}
            unit={(n) => plural(n, "evenement", "evenementen")}
            href={playerHref}
            empty="Nog geen evenementen gespeeld."
          />
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold text-stone-900">Meeste wedstrijden</h2>
          <RankList
            rows={stats.mostMatches}
            unit={(n) => plural(n, "wedstrijd", "wedstrijden")}
            extra={(r) => (r.wins ? `${r.wins} gewonnen` : null)}
            href={playerHref}
            empty="Nog geen wedstrijden in een vrijgegeven planning."
          />
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="mb-2 font-semibold text-stone-900">Meeste inschrijvingen</h2>
        {stats.byRegistrations.length === 0 ? (
          <p className="text-sm text-stone-600">Nog geen inschrijvingen.</p>
        ) : (
          <ol className="divide-y divide-stone-100">
            {stats.byRegistrations.map((e, i) => {
              const { day, month } = formatDay(e.starts_at);
              return (
                <li key={e.id}>
                  <Link href={`/evenementen/${e.id}`} className="flex items-center gap-3 py-2 hover:bg-stone-50">
                    <span className="w-5 text-right text-sm font-semibold text-stone-500">{i + 1}.</span>
                    <span className="w-12 shrink-0 text-center text-xs text-club-800 uppercase">
                      <span className="block text-base leading-none font-bold">{day}</span>
                      {month}
                      {chosen === null && ` ${eventYear(e.starts_at)}`}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-stone-900">{e.title}</span>{" "}
                      {e.upcoming && <Badge tone="amber">Binnenkort</Badge>}
                      <span className="block text-xs text-stone-600">
                        {[
                          e.tennis > 0 && `tennis ${e.tennis}`,
                          e.padel > 0 && `padel ${e.padel}`,
                          e.eats > 0 && `eten ${e.eats}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="text-lg font-bold text-stone-900 tabular-nums">{e.registrations}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <div id="speler" className="mt-4 scroll-mt-20">
        <PlayerHistory key={initial ?? ""} people={people} histories={histories} years={years} initial={initial} />
      </div>
    </>
  );
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-3 text-center shadow-sm">
      <div className="text-2xl font-bold text-club-700 tabular-nums">{value}</div>
      <div className="text-xs text-stone-600">{label}</div>
    </div>
  );
}

function RankList({
  rows,
  unit,
  extra,
  href,
  empty,
}: {
  rows: RankRow[];
  unit: (n: number) => string;
  extra?: (r: RankRow) => string | null;
  href: (id: string) => string;
  empty: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-stone-600">{empty}</p>;
  return (
    <ol className="space-y-1">
      {rows.map((r, i) => (
        <li key={r.member_id} className="flex items-baseline gap-2 text-sm">
          <span className="w-5 text-right font-semibold text-stone-500">
            {i > 0 && rows[i - 1].place === r.place ? "" : `${r.place}.`}
          </span>
          <Link href={href(r.member_id)} className="min-w-0 flex-1 truncate text-stone-900 hover:underline">
            {r.place === 1 && "🏆 "}
            {r.name}
          </Link>
          <span className="text-right text-stone-700 tabular-nums">
            {unit(r.value)}
            {extra?.(r) && <span className="block text-xs text-stone-500">{extra(r)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
