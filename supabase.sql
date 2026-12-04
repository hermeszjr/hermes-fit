-- Hermes Fit: tabela de dados por usuário (1 linha por conta) com segurança por linha.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

drop policy if exists "ver os próprios dados" on public.user_data;
drop policy if exists "criar os próprios dados" on public.user_data;
drop policy if exists "atualizar os próprios dados" on public.user_data;
drop policy if exists "apagar os próprios dados" on public.user_data;

create policy "ver os próprios dados" on public.user_data for select using (auth.uid() = user_id);
create policy "criar os próprios dados" on public.user_data for insert with check (auth.uid() = user_id);
create policy "atualizar os próprios dados" on public.user_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "apagar os próprios dados" on public.user_data for delete using (auth.uid() = user_id);

-- Permissão de uso para quem está logado (projetos novos do Supabase não concedem sozinhos).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.user_data to authenticated;
