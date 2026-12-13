-- AtomicJourney: esquema completo.
-- Supabase > SQL Editor > pegar todo > Run. Se puede ejecutar varias veces.

-- "Hoy" siempre es el día en España, también para el servidor.
create or replace function public.hoy() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Madrid')::date
$$;

-- ---------- Tablas ----------

create table if not exists public.challenge (
  id         boolean primary key default true check (id), -- una sola fila
  start_date date not null,
  end_date   date not null check (end_date > start_date)
);
insert into public.challenge (start_date, end_date)
values (public.hoy(), '2027-03-31')
on conflict (id) do nothing;

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text check (char_length(btrim(name)) between 1 and 20),
  joined_on  date not null default public.hoy(),
  created_at timestamptz not null default now()
);

create table if not exists public.entries (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  day       date not null,
  weight    numeric(4, 1) check (weight between 30 and 300),
  has_front boolean not null default false,
  has_side  boolean not null default false,
  primary key (user_id, day),
  check (weight is not null or has_front or has_side)
);

-- ---------- Jugadores: los dos primeros usuarios, nadie más ----------

create or replace function public.add_player() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7421);
  if (select count(*) from public.profiles) < 2 then
    insert into public.profiles (id) values (new.id);
  end if;
  return new;
end $$;
revoke execute on function public.add_player() from public, anon, authenticated;

drop trigger if exists add_player on auth.users;
create trigger add_player after insert on auth.users
for each row execute function public.add_player();

-- Por si los usuarios se crearon antes de ejecutar este script.
insert into public.profiles (id)
select u.id from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
order by u.created_at
limit greatest(0, 2 - (select count(*) from public.profiles));

create or replace function public.is_player() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()))
$$;

-- ---------- Permisos ----------

alter table public.challenge enable row level security;
alter table public.profiles  enable row level security;
alter table public.entries   enable row level security;

revoke all on public.challenge, public.profiles, public.entries from anon, authenticated;
grant select on public.challenge, public.profiles, public.entries to authenticated;
grant update (name) on public.profiles to authenticated;
grant insert, update on public.entries to authenticated;

drop policy if exists "jugadores leen reto" on public.challenge;
create policy "jugadores leen reto" on public.challenge
for select to authenticated using ((select public.is_player()));

drop policy if exists "jugadores leen perfiles" on public.profiles;
create policy "jugadores leen perfiles" on public.profiles
for select to authenticated using ((select public.is_player()));

drop policy if exists "cada uno cambia su nombre" on public.profiles;
create policy "cada uno cambia su nombre" on public.profiles
for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "jugadores leen registros" on public.entries;
create policy "jugadores leen registros" on public.entries
for select to authenticated using ((select public.is_player()));

-- Solo se escribe el registro propio y solo el de hoy: así nadie puede
-- rellenar días pasados para librarse de la descalificación.
drop policy if exists "cada uno crea su registro de hoy" on public.entries;
create policy "cada uno crea su registro de hoy" on public.entries
for insert to authenticated with check (
  user_id = (select auth.uid()) and day = public.hoy()
  and day <= (select end_date from public.challenge)
);

drop policy if exists "cada uno corrige su registro de hoy" on public.entries;
create policy "cada uno corrige su registro de hoy" on public.entries
for update to authenticated
using (user_id = (select auth.uid()) and day = public.hoy())
with check (user_id = (select auth.uid()) and day = public.hoy());

-- ---------- Fotos: bucket privado, <usuario>/<día>/front.jpg y side.jpg ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.is_my_photo_today(path text) returns boolean
language sql stable set search_path = '' as $$
  select public.is_player() and path in (
    (select auth.uid())::text || '/' || public.hoy()::text || '/front.jpg',
    (select auth.uid())::text || '/' || public.hoy()::text || '/side.jpg'
  )
$$;

drop policy if exists "jugadores ven fotos" on storage.objects;
create policy "jugadores ven fotos" on storage.objects
for select to authenticated using (bucket_id = 'photos' and (select public.is_player()));

drop policy if exists "cada uno sube su foto de hoy" on storage.objects;
create policy "cada uno sube su foto de hoy" on storage.objects
for insert to authenticated with check (bucket_id = 'photos' and public.is_my_photo_today(name));

drop policy if exists "cada uno cambia su foto de hoy" on storage.objects;
create policy "cada uno cambia su foto de hoy" on storage.objects
for update to authenticated
using (bucket_id = 'photos' and public.is_my_photo_today(name))
with check (bucket_id = 'photos' and public.is_my_photo_today(name));
