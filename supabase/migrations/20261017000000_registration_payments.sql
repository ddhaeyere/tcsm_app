-- Organisers keep track per registration of whether the member has paid.
-- Only organisers see and change it: members do not see who paid.
-- The row goes away with the registration; someone who unregisters and
-- registers again starts as not paid.

create table public.registration_payments (
  registration_id uuid primary key references public.registrations (id) on delete cascade,
  paid_at timestamptz not null default now(),
  marked_by uuid references public.profiles (id) on delete set null
);

alter table public.registration_payments enable row level security;

create policy "registration payments: organisers read"
  on public.registration_payments for select to authenticated
  using (public.is_organiser());

-- Writes only go through the function below.
revoke all on public.registration_payments from anon, authenticated;
grant select on public.registration_payments to authenticated;

-- Marks a registration as paid (p_paid true) or not paid. Organisers only.
create function public.set_registration_paid(p_registration_id uuid, p_paid boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_organiser() then
    raise exception 'Alleen beheerders kunnen de betaling aanduiden';
  end if;
  if p_paid then
    insert into public.registration_payments (registration_id, marked_by)
    values (p_registration_id, auth.uid())
    on conflict (registration_id) do nothing;
  else
    delete from public.registration_payments where registration_id = p_registration_id;
  end if;
end;
$$;

revoke all on function public.set_registration_paid(uuid, boolean) from public, anon;
grant execute on function public.set_registration_paid(uuid, boolean) to authenticated;
