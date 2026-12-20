-- Keep the merged list as crew_directory_all; crew_directory shows only real, reachable, active people:
-- a web account with a name, a confirmed e-mail, at least one sign-in, and a position or a project.
-- LINE-only people and crew-list names without an account are left out (nothing is deleted). Pinned accounts always show.
alter view public.crew_directory rename to crew_directory_all;

create table if not exists public.crew_directory_pins (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.crew_directory_pins enable row level security; -- no policies: service role only

create or replace view public.crew_directory with (security_invoker = true) as
select d.* from public.crew_directory_all d
left join auth.users u on u.id = d.profile_id
where d.source = 'account' and (
  exists (select 1 from public.crew_directory_pins p where p.profile_id = d.profile_id)
  or (coalesce(trim(d.name), '') <> '' and coalesce(d.email, '') <> ''
      and u.email_confirmed_at is not null and u.last_sign_in_at is not null
      and (cardinality(d.positions) > 0 or d.projects > 0))
);

revoke all on public.crew_directory, public.crew_directory_all from anon, authenticated;
-- Pins (owner's choice, 20 Dec 2026) were inserted by e-mail in the live DB.
