-- New accounts: Google sign-in puts the name in 'full_name' or 'name' (email sign-up uses 'full_name').
create or replace function public.on_auth_user_created()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_pos text := coalesce(m ->> 'position', '');
begin
  if v_pos not in ('Director', 'Producer', 'Production Manager') then v_pos := ''; end if;
  insert into public.profiles (id, email, full_name, position, company, phone)
  values (new.id, lower(coalesce(new.email, '')), left(coalesce(nullif(m ->> 'full_name', ''), nullif(m ->> 'name', ''), ''), 200), v_pos,
          left(coalesce(m ->> 'company', ''), 200), left(coalesce(m ->> 'phone', ''), 40))
  on conflict (id) do nothing;
  insert into public.project_members (project_id, user_id, role)
    select project_id, new.id, role from public.project_invites where email = lower(new.email)
  on conflict do nothing;
  delete from public.project_invites where email = lower(new.email);
  return new;
end $function$;
