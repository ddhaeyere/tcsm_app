"use client";

import { useState, useTransition } from "react";
import { saveMatchScore } from "@/app/actions/planning";
import {
  isDoubles,
  matchWinner,
  scoreError,
  scoreLabel,
  type GamePair,
  type MatchScore,
} from "@/lib/score";
import type { PlanningMatch } from "@/lib/types";

const BUTTON =
  "inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-sm font-semibold transition disabled:opacity-60";
const CELL =
  "w-11 rounded-md border border-stone-300 bg-white px-1 py-1 text-center text-base tabular-nums focus:border-club-600 focus:outline-none focus:ring-2 focus:ring-club-200";

type Cells = [[string, string, string], [string, string, string]];

function toCells(score: MatchScore | null | undefined): Cells {
  const cells: Cells = [
    ["", "", ""],
    ["", "", ""],
  ];
  if (score?.format === "sets") {
    const columns: GamePair[] = [...score.sets];
    if (score.super_tiebreak) columns[2] = score.super_tiebreak;
    columns.slice(0, 3).forEach(([a, b], i) => {
      cells[0][i] = String(a);
      cells[1][i] = String(b);
    });
  } else if (score?.format === "time") {
    cells[0][0] = String(score.games[0]);
    cells[1][0] = String(score.games[1]);
  }
  return cells;
}

// Reads one column of the form: null when both boxes are empty, an error
// when only one is filled in.
function column(cells: Cells, i: number, label: string): GamePair | null | string {
  const a = cells[0][i].trim();
  const b = cells[1][i].trim();
  if (!a && !b) return null;
  if (!a || !b) return `${label}: vul voor beide kanten iets in.`;
  return [Number(a), Number(b)];
}

// Under a court: the score of the match, and for who may fill it in a
// button that opens a small form. Doubles play two sets and maybe a super
// tiebreak; singles choose between sets (at most three) and on time.
export function MatchScoreBox({
  eventId,
  match,
  canEdit,
  names,
}: {
  eventId: string;
  match: PlanningMatch;
  canEdit: boolean;
  // Short names of team 1 and team 2, for the rows of the form.
  names: [string, string];
}) {
  const doubles = isDoubles(match);
  const score = match.score ?? null;
  const [editing, setEditing] = useState(false);
  const [format, setFormat] = useState<"sets" | "time">(score?.format ?? "sets");
  const [cells, setCells] = useState<Cells>(() => toCells(score));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = () => {
    setFormat(score?.format ?? "sets");
    setCells(toCells(score));
    setError(null);
    setEditing(true);
  };

  const send = (next: MatchScore | null) =>
    startTransition(async () => {
      const res = await saveMatchScore({
        eventId,
        slot: match.slot,
        sport: match.sport,
        court: match.court,
        score: next,
      });
      if (res.error) setError(res.error);
      else setEditing(false);
    });

  const save = () => {
    let next: MatchScore;
    if (format === "time") {
      const games = column(cells, 0, "Games");
      if (typeof games === "string") return setError(games);
      if (!games) return setError("Vul voor beide spelers het aantal games in.");
      next = { format: "time", games };
    } else {
      const cols = [0, 1, 2].map((i) =>
        column(cells, i, i === 2 && doubles ? "Supertiebreak" : `Set ${i + 1}`),
      );
      const wrong = cols.find((c): c is string => typeof c === "string");
      if (wrong) return setError(wrong);
      const [s1, s2, third] = cols as (GamePair | null)[];
      if (!s1 || !s2) return setError("Vul minstens twee sets in.");
      next = doubles
        ? { format: "sets", sets: [s1, s2], super_tiebreak: third }
        : { format: "sets", sets: third ? [s1, s2, third] : [s1, s2], super_tiebreak: null };
    }
    const wrong = scoreError(next, doubles);
    if (wrong) return setError(wrong);
    setError(null);
    send(next);
  };

  if (!editing) {
    if (!score && !canEdit) return null;
    const winner = matchWinner(score);
    return (
      <div className="flex items-center justify-between gap-2 border-t border-black/10 px-2 py-1.5">
        {score ? (
          <span className="text-sm font-semibold tabular-nums text-stone-900">
            {scoreLabel(score)}
            {winner === "draw" && <span className="ml-1 font-normal text-stone-500">gelijk</span>}
          </span>
        ) : (
          <span className="text-xs text-stone-500">Nog geen score</span>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={open}
            className="text-xs font-semibold text-club-700 underline hover:text-club-900"
          >
            {score ? "Aanpassen" : "Score invullen"}
          </button>
        )}
      </div>
    );
  }

  const headers =
    format === "time" ? ["Games"] : ["Set 1", "Set 2", doubles ? "Supertiebreak" : "Set 3"];
  const setCell = (row: 0 | 1, i: number, value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 2);
    setCells((all) => {
      const next = all.map((r) => [...r]) as Cells;
      next[row][i] = digits;
      return next;
    });
    setError(null);
  };

  return (
    <div className="space-y-2 border-t border-black/10 bg-white/80 px-2 py-2">
      {!doubles && (
        <div className="flex gap-1 rounded-lg bg-stone-100 p-0.5 text-xs font-semibold" role="radiogroup">
          {(
            [
              ["sets", "Twee winnende sets"],
              ["time", "Op tijd"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={format === key}
              onClick={() => {
                setFormat(key);
                setError(null);
              }}
              className={`flex-1 rounded-md px-2 py-1 ${format === key ? "bg-white text-club-800 shadow-sm" : "text-stone-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] text-stone-500">
            <th className="text-left font-normal">
              {format === "time" ? "Games tot de tijd om is" : doubles ? "Supertiebreak enkel bij 1-1" : "Set 3 enkel bij 1-1"}
            </th>
            {headers.map((h) => (
              <th key={h} className="px-0.5 font-normal">
                {h === "Supertiebreak" ? "STB" : h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {([0, 1] as const).map((row) => (
            <tr key={row}>
              <td className="max-w-0 truncate pr-1 text-stone-800">{names[row]}</td>
              {headers.map((h, i) => (
                <td key={h} className="px-0.5 py-0.5 text-center">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label={`${names[row]}, ${h}`}
                    value={cells[row][i]}
                    onChange={(e) => setCell(row, i, e.target.value)}
                    className={CELL}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className={`${BUTTON} bg-club-700 text-white hover:bg-club-800`}
        >
          {pending ? "Even geduld…" : "Opslaan"}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={pending}
          className={`${BUTTON} border border-stone-300 bg-white text-stone-800 hover:bg-stone-50`}
        >
          Annuleren
        </button>
        {score && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Score wissen?")) send(null);
            }}
            disabled={pending}
            className="ml-auto text-xs text-stone-500 underline hover:text-red-700"
          >
            Wissen
          </button>
        )}
      </div>
    </div>
  );
}
