-- Planner: tabela de sincronização. Cole tudo no SQL Editor do Supabase e clique em Run.
-- Cada usuário tem UMA linha com o documento do planner; a RLS garante que só o dono lê/grava.

create table if not exists public.planner_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.planner_state enable row level security;

drop policy if exists "planner_select_own" on public.planner_state;
drop policy if exists "planner_insert_own" on public.planner_state;
drop policy if exists "planner_update_own" on public.planner_state;
drop policy if exists "planner_delete_own" on public.planner_state;

create policy "planner_select_own" on public.planner_state for select using (auth.uid() = user_id);
create policy "planner_insert_own" on public.planner_state for insert with check (auth.uid() = user_id);
create policy "planner_update_own" on public.planner_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "planner_delete_own" on public.planner_state for delete using (auth.uid() = user_id);
