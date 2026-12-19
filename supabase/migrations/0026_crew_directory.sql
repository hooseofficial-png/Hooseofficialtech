-- Crew directory: one row per crew person, merged from web accounts (profiles + positions in projects),
-- names typed into a project's crew list (crew_positions), and LINE OA sign-ups (line_users, non-editor).
-- Editors (recruiting pipeline) are not crew and are left out. Read by the admin API (/api/admin/crew) with the service role only.
create or replace view public.crew_directory with (security_invoker = true) as
with editor_profiles as (
  select profile_id from public.line_users where role = 'editor' and profile_id is not null
),
acc as (
  select p.id as profile_id, p.full_name, p.email, p.phone, p.line_id, p.company, p.position, p.created_at,
    regexp_replace(regexp_replace(coalesce(p.phone,''), '\D', '', 'g'), '^66', '0') as phone_key
  from public.profiles p
  where p.id not in (select profile_id from editor_profiles)
),
acc_pos as (
  select pm.user_id as profile_id, nullif(pm.position, '') as pos, pr.id as project_id, pr.name as project_name, pr.start_date
  from public.project_members pm join public.projects pr on pr.id = pm.project_id
),
cl as (
  select c.project_id, c.position, c.name, c.phone, c.line_id, c.created_at,
    regexp_replace(regexp_replace(coalesce(c.phone,''), '\D', '', 'g'), '^66', '0') as phone_key, pr.name as project_name, pr.start_date
  from public.crew_positions c join public.projects pr on pr.id = c.project_id
  where coalesce(c.name, '') <> ''
),
cl_matched as (  -- crew-list names matched to an account by phone when possible
  select cl.*, a.profile_id from cl left join acc a on cl.phone_key <> '' and a.phone_key = cl.phone_key
),
accounts as (
  select 'account'::text as source, a.profile_id::text as person_key, a.profile_id, a.full_name as name, a.email, a.phone, a.line_id, a.company,
    coalesce((select array_agg(distinct x) from unnest(
        array(select pos from acc_pos ap where ap.profile_id = a.profile_id and pos is not null)
        || array(select position from cl_matched m where m.profile_id = a.profile_id)
        || array[nullif(a.position, '')]) x where x is not null), '{}') as positions,
    (select count(distinct project_id) from acc_pos ap where ap.profile_id = a.profile_id) as projects,
    (select string_agg(distinct project_name, ', ') from acc_pos ap where ap.profile_id = a.profile_id) as project_names,
    (select max(start_date) from acc_pos ap where ap.profile_id = a.profile_id) as last_project_date,
    l.line_user_id, coalesce(l.following, false) as line_following, a.created_at
  from acc a
  left join lateral (select x.line_user_id, x.following from public.line_users x where x.profile_id = a.profile_id order by x.following desc limit 1) l on true
),
crew_only as (
  select 'crew_list'::text, 'crew:' || coalesce(nullif(m.phone_key,''), lower(trim(m.name))), null::uuid, min(m.name), null::text, max(m.phone), max(m.line_id), null::text,
    array_agg(distinct m.position), count(distinct m.project_id), string_agg(distinct m.project_name, ', '), max(m.start_date),
    null::text, false, min(m.created_at)
  from cl_matched m where m.profile_id is null
  group by coalesce(nullif(m.phone_key,''), lower(trim(m.name)))
),
line_only as (
  select 'line_oa'::text, 'line:' || l.line_user_id, null::uuid, coalesce(nullif(l.full_name,''), l.display_name), nullif(l.email,''), nullif(l.phone,''), null::text, null::text,
    case when coalesce(l.position,'') <> '' then array[l.position] else '{}'::text[] end, 0::bigint, null::text, null::date,
    l.line_user_id, l.following, l.created_at
  from public.line_users l where coalesce(l.role, '') <> 'editor' and l.profile_id is null
)
select * from accounts
union all select * from crew_only
union all select * from line_only;

revoke all on public.crew_directory from anon, authenticated;
