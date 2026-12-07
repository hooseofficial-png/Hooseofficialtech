-- Recruiting journey v2: interview (Calendly time + 1 h reminder + outcome) → trial work → price offer (accept in LINE)
-- → documents + ID check (team verifies within 3 days) → welcome + ClickUp → active. Every step is logged.
alter table public.line_users drop constraint if exists line_users_status_check;
alter table public.line_users add constraint line_users_status_check check (status = any (array[
  'new','applying','applied','interview','trial','offer','onboarding','approved','rejected','active','blocked']));

alter table public.line_users
  add column if not exists interview_at timestamptz,          -- booked time (Calendly or typed by the team)
  add column if not exists interview_event text,              -- Calendly event uri
  add column if not exists interview_reminded_at timestamptz, -- 1 h LINE reminder sent
  add column if not exists interview_done_at timestamptz,     -- team: interview happened
  add column if not exists no_show_count int not null default 0,
  add column if not exists trial_brief text,
  add column if not exists trial_due_at timestamptz,
  add column if not exists trial_sent_at timestamptz,
  add column if not exists trial_url text,
  add column if not exists trial_submitted_at timestamptz,
  add column if not exists trial_reminded_at timestamptz,
  add column if not exists offer_sent_at timestamptz,
  add column if not exists offer_answer text,                 -- 'accepted' | 'talk'
  add column if not exists offer_answered_at timestamptz,
  add column if not exists docs_sent_at timestamptz,
  add column if not exists docs_submitted_at timestamptz,
  add column if not exists docs_verified_at timestamptz,
  add column if not exists welcome_sent_at timestamptz,
  add column if not exists clickup_joined_at timestamptz;

create table if not exists public.line_events (
  id bigserial primary key,
  line_user_id text not null references public.line_users(line_user_id) on delete cascade,
  kind text not null,            -- stage | action | system | candidate
  label text not null,
  detail text not null default '',
  actor text not null default '', -- admin email, 'ผู้สมัคร' or 'ระบบ'
  created_at timestamptz not null default now()
);
create index if not exists line_events_user_idx on public.line_events (line_user_id, id desc);
alter table public.line_events enable row level security; -- service role only
