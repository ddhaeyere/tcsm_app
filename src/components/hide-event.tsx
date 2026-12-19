"use client";

import { useState, useTransition } from "react";
import { setEventHidden } from "@/app/actions/events";

// Checkbox for organisers to take an event out of the event list. Saves
// right away; off by default, so past events stay visible.
export function HideEvent({ eventId, hidden }: { eventId: string; hidden: boolean }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; message?: string }>({});

  const toggle = (hide: boolean) =>
    startTransition(async () => setResult(await setEventHidden({ eventId, hidden: hide })));

  return (
    <div
      className={`rounded-xl border p-4 ${hidden ? "border-stone-300 bg-stone-100" : "border-stone-200 bg-white"}`}
    >
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={hidden}
          disabled={pending}
          onChange={(e) => toggle(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-club-700"
        />
        <span>
          <span className="block font-medium text-stone-900">
            {pending ? "Even geduld…" : "Evenement niet meer tonen"}
          </span>
          <span className="block text-sm text-stone-600">
            {hidden
              ? "Het evenement staat niet meer in de lijst met evenementen. Via Beheer en via de link blijft het bereikbaar."
              : "Vink aan om het evenement uit de lijst met evenementen te halen, bv. als het al lang voorbij is."}
          </span>
        </span>
      </label>
      {result.error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {result.error}
        </p>
      )}
    </div>
  );
}
