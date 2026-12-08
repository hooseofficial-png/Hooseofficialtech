-- LINE groups the bot joined (daily summary: editing / production / both) and sick-leave requests (jobs due ≤ 14 days released).
create table if not exists public.line_groups (
  group_id text primary key,
  name text not null default '',
  kind text not null default '' check (kind in ('', 'editing', 'production', 'both')),
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  last_summary_at timestamptz
);
alter table public.line_groups enable row level security;
create table if not exists public.line_leaves (
  id bigserial primary key,
  line_user_id text not null references public.line_users(line_user_id) on delete cascade,
  reason text not null default '',
  items jsonb not null default '[]',
  status text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.line_leaves enable row level security;
