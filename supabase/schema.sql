-- ひみつのおさんぽ日記 データベース設定
-- Supabase の「SQL Editor」にこのファイルの中身を全部貼り付けて「Run」を押してください。
-- 何度実行しても大丈夫なように書いてあります。

-- ① 使ってよい人（メンバー）のメールアドレス一覧
create table if not exists public.members (
  email text primary key
);
alter table public.members enable row level security;
-- members は管理画面（Table Editor）からだけ編集します。アプリからは読み書きできません。

create or replace function public.is_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ② うちの子のプロフィール（1人1行）
create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all to authenticated
  using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid() and public.is_member());

-- ③ おさんぽの記録と日記（本人だけが読み書きできる）
create table if not exists public.walks (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists walks_user_idx on public.walks (user_id);
alter table public.walks enable row level security;
drop policy if exists "own walks" on public.walks;
create policy "own walks" on public.walks
  for all to authenticated
  using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid() and public.is_member());

-- ④ みんなの日記（「みんなに見せる」にした日記の文章だけ。メンバー全員が読める）
create table if not exists public.shared (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  dog text not null default '',
  breed text not null default '',
  entries jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.shared enable row level security;
drop policy if exists "members read shared" on public.shared;
create policy "members read shared" on public.shared
  for select to authenticated using (public.is_member());
drop policy if exists "own shared write" on public.shared;
create policy "own shared write" on public.shared
  for insert to authenticated with check (user_id = auth.uid() and public.is_member());
drop policy if exists "own shared update" on public.shared;
create policy "own shared update" on public.shared
  for update to authenticated
  using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid() and public.is_member());
drop policy if exists "own shared delete" on public.shared;
create policy "own shared delete" on public.shared
  for delete to authenticated using (user_id = auth.uid());

-- ⑤ AI日記の回数カウント（1人1日あたりの上限つき）
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
-- ai_usage はアプリから直接は触れません。下の関数だけが更新します。

create or replace function public.use_ai_quota(daily_limit int default 20)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  n int;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if not public.is_member() then
    return json_build_object('ok', false, 'reason', 'not_member');
  end if;
  insert into public.ai_usage (user_id, day, count)
    values (auth.uid(), today, 1)
    on conflict (user_id, day) do update set count = public.ai_usage.count + 1
    returning count into n;
  if n > daily_limit then
    return json_build_object('ok', false, 'reason', 'limit', 'count', n);
  end if;
  return json_build_object('ok', true, 'count', n);
end;
$$;
revoke all on function public.use_ai_quota(int) from public, anon;
grant execute on function public.use_ai_quota(int) to authenticated;

-- ⑥ 写真の置き場所（非公開。本人のフォルダだけ読み書きできる）
insert into storage.buckets (id, name, public)
  values ('photos', 'photos', false)
  on conflict (id) do nothing;

drop policy if exists "own photos read" on storage.objects;
create policy "own photos read" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.is_member());
drop policy if exists "own photos insert" on storage.objects;
create policy "own photos insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.is_member());
drop policy if exists "own photos delete" on storage.objects;
create policy "own photos delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ⑦ メンバーを登録する（下の行の 'you@example.com' を自分のGmailに書き換えて実行）
-- 友達を追加するときも、この1行をメールアドレスだけ変えて実行すればOKです。
-- insert into public.members (email) values ('you@example.com') on conflict do nothing;
