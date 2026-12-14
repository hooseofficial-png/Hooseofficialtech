-- Stage 2 follow-ups for people who passed the portfolio review but have not booked an interview (max 2).
alter table line_users add column if not exists interview_nudges int not null default 0,
  add column if not exists interview_nudged_at timestamptz;
