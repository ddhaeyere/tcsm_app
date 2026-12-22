"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { normalise, score } from "@/components/member-picker";
import { Badge, Card, inputClass } from "@/components/ui";
import { formatDay, sportLabel } from "@/lib/format";
import type { HistoryEvent, StatsPerson } from "@/lib/stats";

// The most players whose events are shown at once.
const MAX_PLAYERS = 5;

// On the stats page: type a name, optionally pick a year, and see that
// player's events with every match: partner, opponents and score.
export function PlayerHistory({
  people,
  histories,
  years,
  initial,
}: {
  people: StatsPerson[];
  histories: Record<string, HistoryEvent[]>;
  years: number[];
  initial: string | null;
}) {
  const [typed, setTyped] = useState(() => people.find((p) => p.id === initial)?.full_name ?? "");
  const [year, setYear] = useState("");
  const query = normalise(typed);

  const found = useMemo(() => {
    if (!query) return [];
    return people
      .map((p, i) => ({ p, i, s: score(p, query) }))
      .filter((r): r is { p: StatsPerson; i: number; s: number } => r.s !== null)
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((r) => r.p);
  }, [people, query]);

  return (
    <Card>
      <h2 className="font-semibold text-stone-900">Speler opzoeken</h2>
      <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
        <label className="block text-sm font-medium text-stone-700">
          Naam
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Voornaam of familienaam…"
            autoComplete="off"
            className={inputClass}
          />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Jaar
          <select value={year} onChange={(e) => setYear(e.target.value)} className={inputClass}>
            <option value="">Alle jaren</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {query && found.length === 0 && (
        <p className="mt-3 text-sm text-stone-600">Niemand met die naam deed al mee aan een evenement.</p>
      )}

      <div className="mt-3 space-y-5">
        {found.slice(0, MAX_PLAYERS).map((p) => {
          const events = (histories[p.id] ?? []).filter((e) => !year || e.year === Number(year));
          const matches = events.flatMap((e) => e.matches);
          const won = matches.filter((m) => m.result === "won").length;
          return (
            <section key={p.id}>
              <h3 className="font-semibold text-stone-900">{p.full_name}</h3>
              <p className="text-sm text-stone-600">
                {events.length === 0
                  ? `Geen evenementen${year ? ` in ${year}` : ""}.`
                  : `${events.length} ${events.length === 1 ? "evenement" : "evenementen"} · ${matches.length} ${
                      matches.length === 1 ? "wedstrijd" : "wedstrijden"
                    }${matches.length ? ` · ${won} gewonnen` : ""}`}
              </p>
              <ul className="mt-2 space-y-3">
                {events.map((e) => {
                  const { day, month } = formatDay(e.starts_at);
                  return (
                    <li key={e.id} className="rounded-lg border border-stone-200 p-3">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <Link href={`/evenementen/${e.id}`} className="font-medium text-club-700 underline">
                          {e.title}
                        </Link>
                        <span className="text-sm text-stone-600">
                          {day} {month} {e.year}
                        </span>
                        {e.upcoming && <Badge tone="amber">Binnenkort</Badge>}
                      </div>
                      {e.took_part && <p className="text-xs text-stone-600">{e.took_part}</p>}
                      {e.matches.length === 0 ? (
                        !e.upcoming && <p className="mt-1 text-sm text-stone-500">Geen wedstrijden in de planning.</p>
                      ) : (
                        <ul className="mt-2 space-y-2">
                          {e.matches.map((m) => (
                            <li
                              key={m.key}
                              className={`rounded-lg border-l-4 bg-stone-50 px-3 py-2 text-sm ${
                                m.sport === "tennis" ? "border-orange-300" : "border-sky-300"
                              }`}
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <strong className="text-stone-900">{m.when}</strong>
                                <span className="text-stone-600">
                                  {sportLabel(m.sport)} {m.kind}
                                </span>
                              </div>
                              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-stone-800">
                                {m.partners.length > 0 && (
                                  <>
                                    <dt className="text-stone-500">Met</dt>
                                    <dd>{m.partners.join(" & ")}</dd>
                                  </>
                                )}
                                <dt className="text-stone-500">Tegen</dt>
                                <dd>{m.opponents.join(" & ")}</dd>
                                {(m.score || m.result) && (
                                  <>
                                    <dt className="text-stone-500">Score</dt>
                                    <dd className="flex flex-wrap items-center gap-2">
                                      {m.score && <span className="font-semibold tabular-nums">{m.score}</span>}
                                      {m.result === "won" && <Badge tone="green">Gewonnen</Badge>}
                                      {m.result === "lost" && <Badge>Verloren</Badge>}
                                    </dd>
                                  </>
                                )}
                              </dl>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {found.length > MAX_PLAYERS && (
          <p className="text-sm text-stone-600">
            Nog {found.length - MAX_PLAYERS} andere spelers gevonden. Typ meer van de naam om te verfijnen.
          </p>
        )}
      </div>
    </Card>
  );
}
