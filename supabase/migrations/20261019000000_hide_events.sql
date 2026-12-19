-- Past events stay in the event list, so members can look back at the
-- planning and fill in scores. Organisers tick "Evenement niet meer tonen"
-- to take an event out of the list; it is off by default. A hidden event
-- stays reachable through its link and in Beheer.
alter table public.events
  add column hidden boolean not null default false;
