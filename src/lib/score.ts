// The score of a match, always seen from team 1 (side_a): [team 1, team 2].
//
// Two ways to play:
// - "sets": two winning sets. A double (two players per side) plays a super
//   tiebreak (to 10) instead of a third set; a single plays a full third set.
// - "time": only for singles. Games are counted until the time is up, e.g.
//   8-3. A draw is possible.
export type GamePair = [number, number];

export type MatchScore =
  | { format: "sets"; sets: GamePair[]; super_tiebreak: GamePair | null }
  | { format: "time"; games: GamePair };

export type Winner = "a" | "b" | "draw" | null;

// Doubles play two sets and maybe a super tiebreak; singles choose between
// sets (at most three) and playing on time.
export function isDoubles(m: { side_a: string[]; side_b: string[] }): boolean {
  return m.side_a.length > 1 || m.side_b.length > 1;
}

function whole(n: unknown, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
}

function pair(p: unknown, max: number): p is GamePair {
  return Array.isArray(p) && p.length === 2 && whole(p[0], max) && whole(p[1], max);
}

// A finished set: 6-0 to 6-4, 7-5 or 7-6.
function validSet([a, b]: GamePair): boolean {
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6));
}

// A finished super tiebreak: at least 10 points and two ahead, e.g. 10-7 or 12-10.
function validSuperTiebreak([a, b]: GamePair): boolean {
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return hi >= 10 && (hi === 10 ? lo <= 8 : hi - lo === 2);
}

// Who won each set: "a" or "b".
function setWinners(sets: GamePair[]): ("a" | "b")[] {
  return sets.map(([a, b]) => (a > b ? "a" : "b"));
}

// Checks a score for a single or a double. Returns what is wrong, in Dutch,
// or null when the score can be saved.
export function scoreError(score: unknown, doubles: boolean): string | null {
  if (!score || typeof score !== "object") return "Vul een score in.";
  const s = score as Partial<Record<string, unknown>>;
  if (s.format === "time") {
    if (doubles) return "Een dubbel speel je in sets, niet op tijd.";
    if (!pair(s.games, 99)) return "Vul voor beide spelers het aantal games in (0 tot 99).";
    if (s.games[0] === 0 && s.games[1] === 0) return "Vul het aantal games in.";
    return null;
  }
  if (s.format !== "sets") return "Kies hoe de wedstrijd gespeeld werd.";
  const sets = s.sets;
  const tb = s.super_tiebreak ?? null;
  if (!Array.isArray(sets) || sets.length < 2 || sets.length > 3)
    return "Vul minstens twee sets in.";
  for (const [i, set] of sets.entries()) {
    if (!pair(set, 7)) return `Set ${i + 1}: vul voor beide kanten 0 tot 7 games in.`;
    if (!validSet(set)) return `Set ${i + 1}: ${set[0]}-${set[1]} is geen afgewerkte set (6-4, 7-5, 7-6, …).`;
  }
  const [first, second] = setWinners(sets.slice(0, 2));
  const even = first !== second;
  if (doubles) {
    if (sets.length > 2) return "Een dubbel speelt geen derde set maar een supertiebreak.";
    if (even && tb === null) return "Het staat 1-1 in sets: vul de supertiebreak in.";
    if (!even && tb !== null) return "Er is maar een supertiebreak als het 1-1 staat in sets.";
    if (tb !== null) {
      if (!pair(tb, 99)) return "Supertiebreak: vul voor beide kanten de punten in.";
      if (!validSuperTiebreak(tb))
        return `Supertiebreak: ${tb[0]}-${tb[1]} kan niet (tot 10, met twee punten verschil).`;
    }
    return null;
  }
  if (tb !== null) return "Een enkel speelt een derde set, geen supertiebreak.";
  if (even && sets.length < 3) return "Het staat 1-1 in sets: vul de derde set in.";
  if (!even && sets.length > 2) return "Er is maar een derde set als het 1-1 staat in sets.";
  return null;
}

// Who won: "a" (team 1), "b" (team 2), "draw" (on time) or null.
export function matchWinner(score: MatchScore | null | undefined): Winner {
  if (!score) return null;
  if (score.format === "time") {
    const [a, b] = score.games;
    return a > b ? "a" : b > a ? "b" : "draw";
  }
  const won = setWinners(score.sets);
  if (score.super_tiebreak) won.push(score.super_tiebreak[0] > score.super_tiebreak[1] ? "a" : "b");
  const a = won.filter((w) => w === "a").length;
  const b = won.length - a;
  return a >= 2 ? "a" : b >= 2 ? "b" : null;
}

// "6-4 3-6 [10-8]", or "8-3 (op tijd)". Seen from team 1 unless flipped.
export function scoreLabel(score: MatchScore, flip = false): string {
  const p = ([a, b]: GamePair) => (flip ? `${b}-${a}` : `${a}-${b}`);
  if (score.format === "time") return `${p(score.games)} (op tijd)`;
  const sets = score.sets.map(p).join(" ");
  return score.super_tiebreak ? `${sets} [${p(score.super_tiebreak)}]` : sets;
}
