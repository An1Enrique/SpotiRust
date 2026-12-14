-- SpotiRust v0.4.0 — Tabla de sincronización en la nube (Supabase)
-- Ejecuta este script una sola vez en: Supabase Dashboard -> SQL Editor -> New query -> Run

create table if not exists public.user_sync (
  user_id uuid primary key references auth.users(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  library jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_sync enable row level security;

-- Seguridad: cada usuario solo puede ver, crear, actualizar y borrar SUS propios datos
drop policy if exists "Users can read own sync data" on public.user_sync;
create policy "Users can read own sync data"
  on public.user_sync for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own sync data" on public.user_sync;
create policy "Users can insert own sync data"
  on public.user_sync for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own sync data" on public.user_sync;
create policy "Users can update own sync data"
  on public.user_sync for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own sync data" on public.user_sync;
create policy "Users can delete own sync data"
  on public.user_sync for delete
  using (auth.uid() = user_id);
