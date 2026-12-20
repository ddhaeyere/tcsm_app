// The score of a match, always seen from team 1 (side_a): [team 1, team 2].
//
// Events last one day or evening and are often played on time, so a score
// does not have to be a finished tennis match: 6-4 0-3 is fine. A double has
// room for two sets and a super tiebreak, a single for three sets. Nothing
// has to be filled in completely, but there is always a winner, chosen in
// the form ("a" or "b").
//
// Older scores can still be { format: "time", games } (singles played on
// time) or sets without a winner; those are shown as before.
export type GamePair = [number, number];

export type Side = "a" | "b";

export type MatchScore =
  | { format: "sets"; sets: GamePair[]; super_tiebreak: GamePair | null; winner?: Side }
  | { format: "time"; games: GamePair; winner?: Side };

export type Winner = Side | "draw" | null;

// The most games in a set, or points in a super tiebreak, that can be filled in.
export const MAX_GAMES = 99;

// Doubles have two sets and maybe a super tiebreak; singles up to three sets.
export function isDoubles(m: { side_a: string[]; side_b: string[] }): boolean {
  return m.side_a.length > 1 || m.side_b.length > 1;
}

function whole(n: unknown, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
}

function pair(p: unknown, max: number): p is GamePair {
  return Array.isArray(p) && p.length === 2 && whole(p[0], max) && whole(p[1], max);
}

// Checks a score for a single or a double. Returns what is wrong, in Dutch,
// or null when the score can be saved.
export function scoreError(score: unknown, doubles: boolean): string | null {
  if (!score || typeof score !== "object") return "Vul een score in.";
  const s = score as Partial<Record<string, unknown>>;
  if (s.format !== "sets") return "Vul de score in per set.";
  const sets = s.sets;
  const tb = s.super_tiebreak ?? null;
  const max = doubles ? 2 : 3;
  if (!Array.isArray(sets) || sets.length > max)
    return doubles ? "Een dubbel heeft hoogstens twee sets." : "Een enkel heeft hoogstens drie sets.";
  for (const [i, set] of sets.entries()) {
    if (!pair(set, MAX_GAMES)) return `Set ${i + 1}: vul voor beide kanten 0 tot ${MAX_GAMES} games in.`;
  }
  if (tb !== null) {
    if (!doubles) return "Een enkel speelt geen supertiebreak.";
    if (!pair(tb, MAX_GAMES)) return `Supertiebreak: vul voor beide kanten 0 tot ${MAX_GAMES} punten in.`;
  }
  if (sets.length === 0 && tb === null) return "Vul minstens één set in.";
  if (s.winner !== "a" && s.winner !== "b") return "Duid de winnaar aan.";
  return null;
}

// The winner that follows from the score alone: whoever won two sets (a
// super tiebreak counts as a set). Null when that is not clear, e.g. 6-4 0-3
// or 7-7: then the winner has to be chosen.
export function clearWinner(sets: GamePair[], superTiebreak: GamePair | null): Side | null {
  const won = [...sets, ...(superTiebreak ? [superTiebreak] : [])]
    .filter(([a, b]) => a !== b)
    .map(([a, b]) => (a > b ? "a" : "b"));
  const a = won.filter((w) => w === "a").length;
  const b = won.length - a;
  return a >= 2 && a > b ? "a" : b >= 2 && b > a ? "b" : null;
}

// Who won: the chosen winner, or for older scores what follows from the
// score ("draw" for an older score on time that ended level).
export function matchWinner(score: MatchScore | null | undefined): Winner {
  if (!score) return null;
  if (score.winner) return score.winner;
  if (score.format === "time") {
    const [a, b] = score.games;
    return a > b ? "a" : b > a ? "b" : "draw";
  }
  return clearWinner(score.sets, score.super_tiebreak);
}

// "6-4 3-6 [10-8]", or "8-3 (op tijd)". Seen from team 1 unless flipped.
export function scoreLabel(score: MatchScore, flip = false): string {
  const p = ([a, b]: GamePair) => (flip ? `${b}-${a}` : `${a}-${b}`);
  if (score.format === "time") return `${p(score.games)} (op tijd)`;
  const sets = score.sets.map(p).join(" ");
  if (!score.super_tiebreak) return sets;
  return sets ? `${sets} [${p(score.super_tiebreak)}]` : `[${p(score.super_tiebreak)}]`;
}
