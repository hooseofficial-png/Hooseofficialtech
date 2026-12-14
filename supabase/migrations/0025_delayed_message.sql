-- A LINE message the team chose to send later (e.g. "not passed" after the interview goes out 6 hours later).
alter table line_users add column if not exists delayed_msg text,
  add column if not exists delayed_at timestamptz;
