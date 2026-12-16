-- Planner · canal do Claude (rotina diária de agenda e prioridades)
-- 1) Troque __CHAVE__ por uma chave longa e aleatória (guarde-a; ela será salva no ambiente do Claude).
-- 2) Rode tudo no SQL Editor do Supabase.
-- O app (logado) lê o feed e só pode gravar req_at/ctx. A rotina do Claude (anon + cabeçalho x-feed-key)
-- só pode gravar data/ran_at. Sem a chave, o anon não vê nem altera nada.

create table if not exists public.planner_feed (
  id int primary key default 1 check (id = 1),
  user_id uuid not null,
  data jsonb not null default '{}'::jsonb,
  ctx jsonb not null default '{}'::jsonb,
  req_at timestamptz,
  ran_at timestamptz
);
alter table public.planner_feed enable row level security;

insert into public.planner_feed (id, user_id)
select 1, id from auth.users order by created_at limit 1
on conflict (id) do nothing;

create or replace function public.feed_key_ok() returns boolean
language sql stable as $$
  select coalesce(current_setting('request.headers', true)::json ->> 'x-feed-key', '') = '__CHAVE__'
$$;

drop policy if exists feed_user_sel on public.planner_feed;
drop policy if exists feed_user_upd on public.planner_feed;
drop policy if exists feed_bot_sel on public.planner_feed;
drop policy if exists feed_bot_upd on public.planner_feed;
create policy feed_user_sel on public.planner_feed for select to authenticated using (auth.uid() = user_id);
create policy feed_user_upd on public.planner_feed for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy feed_bot_sel on public.planner_feed for select to anon using (public.feed_key_ok());
create policy feed_bot_upd on public.planner_feed for update to anon using (public.feed_key_ok()) with check (public.feed_key_ok());

revoke all on public.planner_feed from anon, authenticated;
grant select on public.planner_feed to anon, authenticated;
grant update (data, ran_at) on public.planner_feed to anon;
grant update (req_at, ctx) on public.planner_feed to authenticated;
