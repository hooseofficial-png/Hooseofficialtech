-- Stage 4 'ตกลงรายละเอียดงาน' work scope + the interview's Google Meet link (from Calendly or typed by the team).
alter table public.line_users add column if not exists offer_scope text, add column if not exists interview_join_url text;
