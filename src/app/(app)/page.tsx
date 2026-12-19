import Link from "next/link";
import { Badge, Card, PageTitle } from "@/components/ui";
import { getCurrentMember, requireApprovedProfile } from "@/lib/auth";
import { formatDateTime, formatDay, hoursAgo, isRegistrationOpen } from "@/lib/format";
import { SPORTS, eaters, maxPlayers, offersSport, sportLists } from "@/lib/registrations";
import { createClient } from "@/lib/supabase/server";
import { EVENT_SELECT, type ClubEvent } from "@/lib/types";

export default async function EventsPage() {
  await requireApprovedProfile();
  const me = await getCurrentMember();
  const supabase = await createClient();

  // Today's events stay under "upcoming" for a while after they started.
  // Older events follow under "past", newest first, until an organiser
  // ticks "Evenement niet meer tonen".
  const since = hoursAgo(12).getTime();

  const { data: events } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("hidden", false)
    .order("starts_at");

  const all = (events ?? []) as unknown as ClubEvent[];
  const list = all.filter((e) => Date.parse(e.starts_at) >= since);
  const past = all.filter((e) => Date.parse(e.starts_at) < since).reverse();

  return (
    <>
      <PageTitle sub="Zie wie er al meedoet en schrijf je in.">Clubevenementen</PageTitle>

      {list.length === 0 && (
        <Card>
          <p className="text-stone-600">Er staan nog geen evenementen gepland.</p>
        </Card>
      )}

      <div className="space-y-3">
        {list.map((event) => (
          <EventCard key={event.id} event={event} memberId={me?.id ?? null} />
        ))}
      </div>

      {past.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-semibold text-stone-800">Voorbije evenementen</h2>
          <div className="space-y-3">
            {past.map((event) => (
              <EventCard key={event.id} event={event} memberId={me?.id ?? null} past />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function EventCard({
  event,
  memberId,
  past = false,
}: {
  event: ClubEvent;
  memberId: string | null;
  past?: boolean;
}) {
  const { day, month } = formatDay(event.starts_at);
  const players = event.registrations.filter((r) => r.tennis || r.padel);
  const uniqueNames = players.map((r) => r.member?.full_name ?? "");
  const joined = event.registrations.some((r) => r.member_id === memberId);
  const open = isRegistrationOpen(event);

  return (
    <Link href={`/evenementen/${event.id}`} className="block">
      <Card className={`flex gap-4 transition hover:border-club-600 ${past ? "opacity-80" : ""}`}>
        <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-club-50 py-2 text-club-800">
          <span className="text-2xl leading-none font-bold">{day}</span>
          <span className="text-xs uppercase">{month}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-stone-900">{event.title}</h2>
            {joined && <Badge tone="green">{past ? "Je deed mee" : "Je doet mee"}</Badge>}
            {past ? <Badge>Voorbij</Badge> : !open && <Badge>Inschrijvingen gesloten</Badge>}
            {!past && open && event.registrations_closed_at && <Badge tone="amber">Enkel nog reservelijst</Badge>}
          </div>
          <p className="text-sm text-stone-600">{formatDateTime(event.starts_at)}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {SPORTS.filter((sport) => offersSport(event, sport)).map((sport) => {
              const { players: playing, reserves } = sportLists(event, sport);
              const max = maxPlayers(event, sport);
              return (
                <Badge key={sport} tone={sport === "padel" ? "club" : "neutral"}>
                  {sport === "padel" ? "Padel" : "Tennis"}: {playing.length}
                  {max !== null && ` / ${max}`}
                  {reserves.length > 0 && ` + ${reserves.length} reserve`}
                </Badge>
              );
            })}
            {event.catering && (
              <Badge tone="amber">
                {event.catering}: {eaters(event).length}
              </Badge>
            )}
          </div>
          <p className="mt-2 text-sm text-stone-700">
            {uniqueNames.length === 0 ? (
              past ? "Niemand ingeschreven." : "Nog niemand ingeschreven. Wees de eerste!"
            ) : (
              <>
                <strong>{uniqueNames.length}</strong>{" "}
                {uniqueNames.length === 1
                  ? past ? "speler deed" : "speler doet"
                  : past ? "spelers deden" : "spelers doen"}{" "}
                mee:{" "}
                {uniqueNames.slice(0, 4).join(", ")}
                {uniqueNames.length > 4 && ` en ${uniqueNames.length - 4} anderen`}
              </>
            )}
          </p>
        </div>
      </Card>
    </Link>
  );
}
