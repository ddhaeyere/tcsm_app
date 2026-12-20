import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteEvent, updateEvent } from "@/app/actions/events";
import { RegisterCard, RegistrationOverview } from "@/components/event-registrations";
import { CloseRegistrations } from "@/components/close-registrations";
import { EventPlanningPanel, EventTabs, loadPlanning } from "@/components/event-planning";
import { HideEvent } from "@/components/hide-event";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, PageTitle } from "@/components/ui";
import { getCurrentMember, isOrganiser, requireEventOrganiser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { EVENT_SELECT, MEMBER_COLUMNS, type ClubEvent, type ClubMember } from "@/lib/types";
import { EventFields } from "../event-fields";

export const metadata: Metadata = { title: "Evenement beheren" };

export default async function ManageEventPage({
  params,
  searchParams,
}: PageProps<"/beheer/evenementen/[id]">) {
  const { id } = await params;
  const { tab, weergave } = await searchParams;
  const profile = await requireEventOrganiser(id);
  // Only general admins choose event admins and delete events.
  const general = isOrganiser(profile);
  const me = await getCurrentMember();
  const supabase = await createClient();

  const [{ data }, { data: memberRows }] = await Promise.all([
    supabase.from("events").select(EVENT_SELECT).eq("id", id).maybeSingle(),
    supabase.from("club_members").select(MEMBER_COLUMNS).order("last_name").order("first_name"),
  ]);
  if (!data) notFound();
  const event = data as unknown as ClubEvent;
  const members = (memberRows ?? []) as ClubMember[];

  const base = `/beheer/evenementen/${event.id}`;
  const tabs = (
    <EventTabs
      tabs={[
        ["beheer", "Inschrijvingen en gegevens"],
        ["planning", "Planning"],
      ]}
      active={tab === "planning" ? "planning" : "beheer"}
      href={(key) => (key === "planning" ? `${base}?tab=planning` : base)}
    />
  );

  if (tab === "planning") {
    const { planning, matches } = await loadPlanning(supabase, event.id);
    const scoring = weergave === "scores" && planning !== null;
    return (
      <>
        <ManageHeader event={event} />
        {tabs}
        <EventPlanningPanel
          event={event}
          members={members}
          myMemberId={me?.id ?? null}
          organiser
          planning={planning}
          matches={matches}
          scoring={scoring}
          modeHref={(scores) => `${base}?tab=planning${scores ? "&weergave=scores" : ""}`}
        />
      </>
    );
  }

  const registeredBy = [
    ...new Set(event.registrations.map((r) => r.registered_by).filter((id): id is string => !!id)),
  ];
  const { data: profileRows } = registeredBy.length
    ? await supabase.from("profiles").select("id, full_name").in("id", registeredBy)
    : { data: [] };
  const profileName = new Map((profileRows ?? []).map((p) => [p.id as string, p.full_name as string]));

  // Who already paid, by registration id. Only organisers can read this.
  const registrationIds = event.registrations.map((r) => r.id);
  const { data: paymentRows } = registrationIds.length
    ? await supabase
        .from("registration_payments")
        .select("registration_id, paid_at")
        .in("registration_id", registrationIds)
    : { data: [] };
  const paidAt = new Map(
    (paymentRows ?? []).map((p) => [p.registration_id as string, p.paid_at as string]),
  );

  return (
    <>
      <ManageHeader event={event} />
      {tabs}

      <div className="mb-6 space-y-4">
        <CloseRegistrations eventId={event.id} closedAt={event.registrations_closed_at} />
        <HideEvent eventId={event.id} hidden={event.hidden} />
        <RegistrationOverview
          event={event}
          me={me}
          manage
          registeredByNames={profileName}
          paidAt={paidAt}
          assignAdmins={general}
        />
        <RegisterCard event={event} profile={profile} me={me} members={members} organiser />
      </div>

      <h2 className="mb-2 text-lg font-semibold">Gegevens</h2>
      <Card className="mb-6">
        <ActionForm action={updateEvent} className="space-y-4">
          <input type="hidden" name="event_id" value={event.id} />
          <EventFields event={event} />
          <SubmitButton>Opslaan</SubmitButton>
        </ActionForm>
      </Card>

      {general && (
        <ActionForm action={deleteEvent}>
          <input type="hidden" name="event_id" value={event.id} />
          <SubmitButton
            variant="danger"
            confirm="Dit evenement en alle inschrijvingen verwijderen? Dit kan niet ongedaan gemaakt worden."
          >
            Evenement verwijderen
          </SubmitButton>
        </ActionForm>
      )}
    </>
  );
}

function ManageHeader({ event }: { event: ClubEvent }) {
  return (
    <>
      <div className="flex justify-between text-sm">
        <Link href="/beheer" className="text-club-700 underline">
          ← Beheer
        </Link>
        <Link href={`/evenementen/${event.id}`} className="text-club-700 underline">
          Bekijk als lid
        </Link>
      </div>
      <PageTitle sub={formatDateTime(event.starts_at)}>{event.title}</PageTitle>
    </>
  );
}
