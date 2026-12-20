"use client";

import { useState, useTransition } from "react";
import { saveMatchScore } from "@/app/actions/planning";
import {
  clearWinner,
  isDoubles,
  matchWinner,
  scoreError,
  scoreLabel,
  type GamePair,
  type MatchScore,
  type Side,
} from "@/lib/score";
import type { PlanningMatch } from "@/lib/types";

const BUTTON =
  "inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-sm font-semibold transition disabled:opacity-60";
const CELL =
  "w-11 rounded-md border border-stone-300 bg-white px-1 py-1 text-center text-base tabular-nums focus:border-club-600 focus:outline-none focus:ring-2 focus:ring-club-200";

type Cells = [[string, string, string], [string, string, string]];

// Puts a saved score in the three columns of the form: Set 1, Set 2 and the
// super tiebreak (doubles) or Set 3 (singles). An older score on time goes
// in Set 1.
function toCells(score: MatchScore | null | undefined): Cells {
  const cells: Cells = [
    ["", "", ""],
    ["", "", ""],
  ];
  const put = (i: number, [a, b]: GamePair) => {
    cells[0][i] = String(a);
    cells[1][i] = String(b);
  };
  if (score?.format === "sets") {
    score.sets.slice(0, 3).forEach((set, i) => put(i, set));
    if (score.super_tiebreak) put(2, score.super_tiebreak);
  } else if (score?.format === "time") {
    put(0, score.games);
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

// The form as a score: the sets that are filled in (in order) and, for a
// double, the super tiebreak. An error when a column is half filled in.
function readCells(cells: Cells, doubles: boolean): { sets: GamePair[]; tb: GamePair | null } | string {
  const labels = ["Set 1", "Set 2", doubles ? "Supertiebreak" : "Set 3"];
  const cols = labels.map((label, i) => column(cells, i, label));
  const wrong = cols.find((c): c is string => typeof c === "string");
  if (wrong) return wrong;
  const filled = cols as (GamePair | null)[];
  const sets = (doubles ? filled.slice(0, 2) : filled).filter((c): c is GamePair => c !== null);
  return { sets, tb: doubles ? filled[2] : null };
}

// Under a court: the score of the match, and for who may fill it in a
// button that opens a small form. Doubles have two sets and a super
// tiebreak, singles three sets; nothing has to be complete (matches are
// often played on time), but a winner has to be chosen. When someone won two
// sets the winner is ticked already.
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
  const [cells, setCells] = useState<Cells>(() => toCells(score));
  // The winner ticked in the form; null until someone ticks one (then the
  // winner that follows from the score, if any, is shown ticked).
  const [picked, setPicked] = useState<Side | null>(score?.winner ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const read = readCells(cells, doubles);
  const suggested = typeof read === "string" ? null : clearWinner(read.sets, read.tb);
  const winner = picked ?? suggested;

  const open = () => {
    setCells(toCells(score));
    setPicked(score?.winner ?? null);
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
    if (typeof read === "string") return setError(read);
    if (read.sets.length === 0 && !read.tb) return setError("Vul minstens één set in.");
    if (!winner) return setError("Duid de winnaar aan: dat volgt niet vanzelf uit de score.");
    const next: MatchScore = { format: "sets", sets: read.sets, super_tiebreak: read.tb, winner };
    const wrong = scoreError(next, doubles);
    if (wrong) return setError(wrong);
    setError(null);
    send(next);
  };

  if (!editing) {
    if (!score && !canEdit) return null;
    const shown = matchWinner(score);
    return (
      <div className="flex items-center justify-between gap-2 border-t border-black/10 px-2 py-1.5">
        {score ? (
          <span className="text-sm font-semibold tabular-nums text-stone-900">
            {scoreLabel(score)}
            {shown === "draw" && <span className="ml-1 font-normal text-stone-500">gelijk</span>}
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

  const headers = ["Set 1", "Set 2", doubles ? "STB" : "Set 3"];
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
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] text-stone-500">
            <th className="text-left font-normal">Niet alles hoeft ingevuld</th>
            {headers.map((h) => (
              <th key={h} className="px-0.5 font-normal" title={h === "STB" ? "Supertiebreak" : undefined}>
                {h}
              </th>
            ))}
            <th className="px-0.5 font-normal">Winnaar</th>
          </tr>
        </thead>
        <tbody>
          {([0, 1] as const).map((row) => {
            const side: Side = row === 0 ? "a" : "b";
            return (
              <tr key={row}>
                <td className="max-w-0 truncate pr-1 text-stone-800">{names[row]}</td>
                {headers.map((h, i) => (
                  <td key={h} className="px-0.5 py-0.5 text-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      aria-label={`${names[row]}, ${h === "STB" ? "supertiebreak" : h}`}
                      value={cells[row][i]}
                      onChange={(e) => setCell(row, i, e.target.value)}
                      className={CELL}
                    />
                  </td>
                ))}
                <td className="px-0.5 py-0.5 text-center">
                  <input
                    type="radio"
                    name={`winnaar-${match.sport}-${match.slot}-${match.court}`}
                    aria-label={`${names[row]} won`}
                    checked={winner === side}
                    onChange={() => {
                      setPicked(side);
                      setError(null);
                    }}
                    className="h-5 w-5 accent-club-700"
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!winner && !error && (
        <p className="text-xs text-stone-500">Duid aan wie gewonnen heeft.</p>
      )}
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
