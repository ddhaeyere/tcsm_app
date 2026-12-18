import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RegisterCard, RegistrationOverview } from "@/components/event-registrations";
import { PlanningEditor } from "@/components/planning-editor";
import { PlanningView } from "@/components/planning-view";
import { PlayerSearch } from "@/components/player-search";
import {
  getCurrentMember,
  isOrganiser,
  requireApprovedProfile,
} from "@/lib/auth";
import {
  formatDateTime,
  isRegistrationOpen,
  registrationClosesAt,
} from "@/lib/format";
import { eventStartTime, plannablePlayers } from "@/lib/planning";
import { SPORTS, describeChoice, offersSport, reservePlace } from "@/lib/registrations";
import { createClient } from "@/lib/supabase/server";
import {
  EVENT_SELECT,
  MEMBER_COLUMNS,
  type ClubEvent,
  type ClubMember,
  type EventPlanning,
  type PlanningMatch,
} from "@/lib/types";

export const metadata: Metadata = { title: "Evenement" };

export default async function EventPage({
  params,
  searchParams,
}: PageProps<"/evenementen/[id]">) {
  const { id } = await params;
  const { tab, weergave } = await searchParams;
  const profile = await requireApprovedProfile();
  const me = await getCurrentMember();
  const supabase = await createClient();

  // The planning rows come back only for organisers, or for everyone once
  // the planning is released (row level security).
  const [{ data }, { data: memberRows }, { data: planningRow }, { data: matchRows }] =
    await Promise.all([
      supabase.from("events").select(EVENT_SELECT).eq("id", id).maybeSingle(),
      supabase
        .from("club_members")
        .select(MEMBER_COLUMNS)
        .order("last_name")
        .order("first_name"),
      supabase
        .from("event_plannings")
        .select("event_id, tennis_slots, padel_slots, tennis_courts, padel_courts, tennis_slot_times, padel_slot_times, released_at, updated_at")
        .eq("event_id", id)
        .maybeSingle(),
      supabase
        .from("planning_matches")
        .select("slot, sport, court, side_a, side_b, score")
        .eq("event_id", id),
    ]);
  if (!data) notFound();

  const planning = (planningRow as EventPlanning | null) ?? null;
  const matches = (matchRows ?? []) as PlanningMatch[];
  const organiser = isOrganiser(profile);
  const showPlanningTab = organiser || planning?.released_at != null;
  // Once the planning is released it is what most members come for, so it
  // opens first. Before that (organisers only) registrations stay the default.
  const defaultTab = planning?.released_at != null ? "planning" : "inschrijven";
  const activeTab =
    tab === "planning" && showPlanningTab
      ? "planning"
      : tab === "inschrijven"
        ? "inschrijven"
        : defaultTab;
  const tabHref = (key: "planning" | "inschrijven") =>
    key === defaultTab ? `/evenementen/${id}` : `/evenementen/${id}?tab=${key}`;
  // Organisers switch the planning tab between placing players and filling
  // in scores.
  const scoring = organiser && weergave === "scores" && planning !== null;
  const modeHref = (scores: boolean) => {
    const query = new URLSearchParams();
    if (defaultTab !== "planning") query.set("tab", "planning");
    if (scores) query.set("weergave", "scores");
    const q = query.toString();
    return q ? `/evenementen/${id}?${q}` : `/evenementen/${id}`;
  };

  const event = data as unknown as ClubEvent;
  const members = (memberRows ?? []) as ClubMember[];
  const open = isRegistrationOpen(event);
  // Admins keep registering members after the deadline.
  const canRegister = open || isOrganiser(profile);
  const mine = me && event.registrations.find((r) => r.member_id === me.id);
  const myReserves = me
    ? SPORTS.map((sport) => ({ sport, place: reservePlace(event, sport, me.id) })).filter(
        (r) => r.place !== null,
      )
    : [];

  return (
    <>
      <Link href="/" className="text-sm text-club-700 underline">
        ← Alle evenementen
      </Link>

      <div className="mt-2 mb-4">
        <h1 className="text-2xl font-bold">{event.title}</h1>
        <p className="mt-1 text-stone-700">
          {formatDateTime(event.starts_at)}
          {event.location && ` · ${event.location}`}
        </p>
        <p className="mt-1 text-sm text-stone-600">
          {open && event.registrations_closed_at
            ? "De inschrijvingen zijn afgesloten. Wie nu nog inschrijft voor tennis of padel, komt op de reservelijst."
            : open
            ? `Inschrijven kan tot ${formatDateTime(registrationClosesAt(event).toISOString())}.`
            : isOrganiser(profile)
              ? "De inschrijvingen zijn gesloten. Als beheerder kan je nog leden inschrijven."
              : "De inschrijvingen zijn gesloten."}
        </p>
        {event.description && (
          <p className="mt-3 whitespace-pre-line text-stone-800">
            {event.description}
          </p>
        )}
        {organiser && (
          <Link
            href={`/beheer/evenementen/${event.id}`}
            className="mt-3 inline-block text-sm text-club-700 underline"
          >
            Evenement beheren
          </Link>
        )}
      </div>

      {mine && (
        <p className="mb-4 rounded-lg bg-club-50 p-3 text-sm text-club-900">
          <strong>Je bent ingeschreven</strong> voor {describeChoice(mine, event.catering)}.
          {myReserves.map((r) => (
            <span key={r.sport}>
              {" "}
              Voor {r.sport} sta je op de reservelijst (plaats {r.place}).
            </span>
          ))}
        </p>
      )}

      {showPlanningTab && (
        <nav className="mb-4 flex gap-1 rounded-xl bg-stone-100 p-1" aria-label="Onderdelen">
          {(
            [
              ["planning", "Planning"],
              ["inschrijven", "Inschrijven"],
            ] as const
          ).map(([key, label]) => (
            <Link
              key={key}
              href={tabHref(key)}
              scroll={false}
              aria-current={activeTab === key ? "page" : undefined}
              className={`flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold ${
                activeTab === key ? "bg-white text-club-800 shadow-sm" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {label}
              {key === "planning" && organiser && !planning?.released_at && (
                <span className="ml-1 font-normal text-stone-500">(verborgen)</span>
              )}
            </Link>
          ))}
        </nav>
      )}

      {activeTab === "inschrijven" ? (
        <div className="space-y-4">
          {canRegister && <RegisterCard event={event} profile={profile} me={me} members={members} />}
          <RegistrationOverview event={event} me={me} />
        </div>
      ) : (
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
                myMemberId={me?.id ?? null}
              />
            )
          )}
        </div>
      )}
    </>
  );
}
