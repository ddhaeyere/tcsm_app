"use client";

import { useMemo, useState } from "react";
import { normalise, score } from "@/components/member-picker";
import { Card, inputClass } from "@/components/ui";
import { sportLabel } from "@/lib/format";
import {
  courtLabel,
  matchKey,
  slotLabel,
  sportSetup,
  toMinutes,
} from "@/lib/planning";
import { SPORTS } from "@/lib/registrations";
import { scoreLabel } from "@/lib/score";
import type { EventPlanning, PlanningMatch } from "@/lib/types";

export interface SearchPerson {
  id: string;
  full_name: string;
  first_name: string;
  last_name: string;
}

// The most players whose matches are shown at once.
const MAX_PLAYERS = 5;

// Above the planning: type a name and see that player's matches, with the
// time slot, sport and single or double, the court, the partner and the
// opponents.
export function PlayerSearch({
  planning,
  matches,
  people,
}: {
  planning: EventPlanning;
  matches: PlanningMatch[];
  people: SearchPerson[];
}) {
  const [typed, setTyped] = useState("");
  const query = normalise(typed);

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const name = (id: string) => byId.get(id)?.full_name ?? "Onbekend";
  const start = (m: PlanningMatch) => {
    const t = sportSetup(planning, m.sport).times[m.slot - 1]?.start;
    return t ? toMinutes(t) : m.slot * 10000;
  };

  // Only people who play somewhere in the planning can be found.
  const planned = useMemo(() => {
    const ids = new Set(matches.flatMap((m) => [...m.side_a, ...m.side_b]));
    return people.filter((p) => ids.has(p.id));
  }, [matches, people]);

  const found = useMemo(() => {
    if (!query) return [];
    return planned
      .map((p, i) => ({ p, i, s: score(p, query) }))
      .filter(
        (r): r is { p: SearchPerson; i: number; s: number } => r.s !== null,
      )
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((r) => r.p);
  }, [planned, query]);

  return (
    <Card>
      <label className="block text-sm font-medium text-stone-700">
        Speler opzoeken
        <input
          type="search"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Typ een voornaam of familienaam…"
          autoComplete="off"
          className={inputClass}
        />
      </label>

      {query && found.length === 0 && (
        <p className="mt-3 text-sm text-stone-600">
          Niemand met die naam speelt mee in deze planning.
        </p>
      )}

      {found.length > 0 && (
        <div className="mt-3 space-y-3">
          {found.slice(0, MAX_PLAYERS).map((p) => {
            const own = matches
              .filter((m) => [...m.side_a, ...m.side_b].includes(p.id))
              .sort(
                (a, b) =>
                  start(a) - start(b) ||
                  SPORTS.indexOf(a.sport) - SPORTS.indexOf(b.sport),
              );
            return (
              <div key={p.id}>
                <h3 className="font-semibold text-stone-900">{p.full_name}</h3>
                <ul className="mt-1 space-y-2">
                  {own.map((m) => {
                    const mySide = m.side_a.includes(p.id)
                      ? m.side_a
                      : m.side_b;
                    const otherSide = mySide === m.side_a ? m.side_b : m.side_a;
                    const partners = mySide.filter((id) => id !== p.id);
                    const double = m.side_a.length > 1 || m.side_b.length > 1;
                    return (
                      <li
                        key={matchKey(m)}
                        className={`rounded-lg border-l-4 bg-stone-50 px-3 py-2 text-sm ${m.sport === "tennis" ? "border-orange-300" : "border-sky-300"}`}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <strong className="text-stone-900">
                            {slotLabel(
                              sportSetup(planning, m.sport).times,
                              m.slot,
                            )}
                          </strong>
                          <span className="text-stone-600">
                            {sportLabel(m.sport)} {double ? "dubbel" : "enkel"}{" "}
                            · {courtLabel(m.sport, m.court)}
                          </span>
                        </div>
                        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-stone-800">
                          {partners.length > 0 && (
                            <>
                              <dt className="text-stone-500">Met</dt>
                              <dd>{partners.map(name).join(" & ")}</dd>
                            </>
                          )}
                          <dt className="text-stone-500">Tegen</dt>
                          <dd>
                            {otherSide.length
                              ? otherSide.map(name).join(" & ")
                              : "–"}
                          </dd>
                          {m.score && (
                            <>
                              <dt className="text-stone-500">Score</dt>
                              <dd className="font-semibold tabular-nums">
                                {/* Seen from the player that was looked up. */}
                                {scoreLabel(m.score, mySide === m.side_b)}
                              </dd>
                            </>
                          )}
                        </dl>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          {found.length > MAX_PLAYERS && (
            <p className="text-sm text-stone-600">
              Nog {found.length - MAX_PLAYERS} andere spelers gevonden. Typ meer
              van de naam om te verfijnen.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
