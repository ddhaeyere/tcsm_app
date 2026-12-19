import Link from "next/link";
import { PlanningEditor } from "@/components/planning-editor";
import { PlanningView } from "@/components/planning-view";
import { PlayerSearch } from "@/components/player-search";
import { eventStartTime, plannablePlayers } from "@/lib/planning";
import { SPORTS, offersSport } from "@/lib/registrations";
import type { createClient } from "@/lib/supabase/server";
import type { ClubEvent, ClubMember, EventPlanning, PlanningMatch } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// The planning of an event and its matches. The rows come back only for
// organisers, or for everyone once the planning is released (row level
// security).
export async function loadPlanning(supabase: Supabase, eventId: string) {
  const [{ data: planningRow }, { data: matchRows }] = await Promise.all([
    supabase
      .from("event_plannings")
      .select("event_id, tennis_slots, padel_slots, tennis_courts, padel_courts, tennis_slot_times, padel_slot_times, released_at, updated_at")
      .eq("event_id", eventId)
      .maybeSingle(),
    supabase
      .from("planning_matches")
      .select("slot, sport, court, side_a, side_b, score")
      .eq("event_id", eventId),
  ]);
  return {
    planning: (planningRow as EventPlanning | null) ?? null,
    matches: (matchRows ?? []) as PlanningMatch[],
  };
}

// The Planning tab: shown on the event page and in Beheer. Organisers switch
// between placing players and filling in scores; members see it read only.
export function EventPlanningPanel({
  event,
  members,
  myMemberId,
  organiser,
  planning,
  matches,
  scoring,
  modeHref,
}: {
  event: ClubEvent;
  members: ClubMember[];
  myMemberId: string | null;
  organiser: boolean;
  planning: EventPlanning | null;
  matches: PlanningMatch[];
  scoring: boolean;
  modeHref: (scores: boolean) => string;
}) {
  return (
    <div className="space-y-4">
      {planning && matches.length > 0 && (
        <PlayerSearch
          planning={planning}
          matches={matches}
          people={members.map(({ id, full_name, first_name, last_name }) => ({
            id,
            full_name,
            first_name,
            last_name,
          }))}
        />
      )}
      {organiser && planning && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-stone-600">Weergave:</span>
          {(
            [
              [false, "Indelen"],
              [true, "Scores invullen"],
            ] as const
          ).map(([scores, label]) => (
            <Link
              key={label}
              href={modeHref(scores)}
              scroll={false}
              aria-current={scoring === scores ? "page" : undefined}
              className={`rounded-full border px-3 py-1 font-semibold ${
                scoring === scores
                  ? "border-club-700 bg-club-700 text-white"
                  : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              {label}
            </Link>
          ))}
        </div>
      )}
      {organiser && !scoring ? (
        <PlanningEditor
          eventId={event.id}
          planning={planning}
          matches={matches}
          players={plannablePlayers(event)}
          sports={SPORTS.filter((s) => offersSport(event, s))}
          defaultStart={eventStartTime(event.starts_at)}
        />
      ) : (
        planning && (
          <PlanningView
            eventId={event.id}
            scoreAll={organiser}
            planning={planning}
            matches={matches}
            people={new Map(members.map((m) => [m.id, m]))}
            myMemberId={myMemberId}
          />
        )
      )}
    </div>
  );
}

// The tab bar above an event: links that keep the page and switch the part.
export function EventTabs<K extends string>({
  tabs,
  active,
  href,
}: {
  tabs: readonly (readonly [K, React.ReactNode])[];
  active: K;
  href: (key: K) => string;
}) {
  return (
    <nav className="mb-4 flex gap-1 rounded-xl bg-stone-100 p-1" aria-label="Onderdelen">
      {tabs.map(([key, label]) => (
        <Link
          key={key}
          href={href(key)}
          scroll={false}
          aria-current={active === key ? "page" : undefined}
          className={`flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold ${
            active === key ? "bg-white text-club-800 shadow-sm" : "text-stone-600 hover:text-stone-900"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
