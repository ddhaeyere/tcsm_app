import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RegisterCard, RegistrationOverview } from "@/components/event-registrations";
import { EventPlanningPanel, EventTabs, loadPlanning } from "@/components/event-planning";
import { canManageEvent, getCurrentMember, requireApprovedProfile } from "@/lib/auth";
import {
  formatDateTime,
  isRegistrationOpen,
  registrationClosesAt,
} from "@/lib/format";
import { SPORTS, describeChoice, reservePlace } from "@/lib/registrations";
import { createClient } from "@/lib/supabase/server";
import { EVENT_SELECT, MEMBER_COLUMNS, type ClubEvent, type ClubMember } from "@/lib/types";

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

  const [{ data }, { data: memberRows }, { planning, matches }] = await Promise.all([
    supabase.from("events").select(EVENT_SELECT).eq("id", id).maybeSingle(),
    supabase
      .from("club_members")
      .select(MEMBER_COLUMNS)
      .order("last_name")
      .order("first_name"),
    loadPlanning(supabase, id),
  ]);
  if (!data) notFound();

  // General admins, and the admins of this event.
  const organiser = await canManageEvent(profile, id);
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
  const canRegister = open || organiser;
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
            : organiser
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
        <EventTabs
          tabs={[
            [
              "planning",
              <>
                Planning
                {organiser && !planning?.released_at && (
                  <span className="ml-1 font-normal text-stone-500">(verborgen)</span>
                )}
              </>,
            ],
            ["inschrijven", "Inschrijven"],
          ]}
          active={activeTab}
          href={tabHref}
        />
      )}

      {activeTab === "inschrijven" ? (
        <div className="space-y-4">
          {canRegister && (
            <RegisterCard event={event} profile={profile} me={me} members={members} organiser={organiser} />
          )}
          <RegistrationOverview event={event} me={me} />
        </div>
      ) : (
        <EventPlanningPanel
          event={event}
          members={members}
          myMemberId={me?.id ?? null}
          organiser={organiser}
          planning={planning}
          matches={matches}
          scoring={scoring}
          modeHref={modeHref}
        />
      )}
    </>
  );
}
