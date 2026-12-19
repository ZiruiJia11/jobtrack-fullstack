-- Additive schema for the AI assistant. Creates new tables and functions only;
-- existing tables and rows are not changed. Safe to run more than once.

-- One row per assistant answer. Never holds prompts, CV text, job descriptions or answers.
create table if not exists public.ai_assistant_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('ask', 'jd_match')),
  status text not null check (status in ('ok', 'error')),
  outcome text,
  question text check (char_length(question) <= 300), -- redacted; ask only
  tool_calls jsonb not null default '[]'::jsonb,      -- tool names only
  model text not null,
  prompt_version text not null,
  latency_ms integer not null default 0,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  grounding_checked integer not null default 0,
  grounding_failed integer not null default 0,
  rating smallint check (rating in (-1, 1)),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists ai_assistant_events_created_idx on public.ai_assistant_events (created_at desc);

create table if not exists public.ai_assistant_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  usage_date date not null,
  attempts integer not null default 0,
  primary key (user_id, kind, usage_date)
);
create table if not exists public.ai_assistant_budget (
  kind text not null,
  usage_date date not null,
  attempts integer not null default 0,
  primary key (kind, usage_date)
);

-- Server only: no policies, and no grants to browser roles.
alter table public.ai_assistant_events enable row level security;
alter table public.ai_assistant_usage enable row level security;
alter table public.ai_assistant_budget enable row level security;
revoke all on public.ai_assistant_events, public.ai_assistant_usage, public.ai_assistant_budget from anon, authenticated;
grant all on public.ai_assistant_events, public.ai_assistant_usage, public.ai_assistant_budget to service_role;

-- Reserves one attempt before the model is called. Limits come from server config.
create or replace function public.consume_ai_assistant_attempt(
  p_user_id uuid, p_kind text, p_user_limit integer, p_site_limit integer
)
returns table (allowed boolean, used integer, daily_limit integer, resets_at timestamptz, reason text)
language plpgsql security invoker set search_path = '' as $$
declare
  day_key date := (statement_timestamp() at time zone 'Pacific/Auckland')::date;
  next_reset timestamptz := ((day_key + 1)::timestamp at time zone 'Pacific/Auckland');
  user_used integer;
  total_used integer;
begin
  -- Always lock the shared row before the user row, so requests cannot deadlock.
  insert into public.ai_assistant_budget (kind, usage_date) values (p_kind, day_key) on conflict do nothing;
  select b.attempts into total_used from public.ai_assistant_budget b
    where b.kind = p_kind and b.usage_date = day_key for update;
  insert into public.ai_assistant_usage (user_id, kind, usage_date) values (p_user_id, p_kind, day_key) on conflict do nothing;
  select u.attempts into user_used from public.ai_assistant_usage u
    where u.user_id = p_user_id and u.kind = p_kind and u.usage_date = day_key for update;
  if user_used >= p_user_limit then
    return query select false, user_used, p_user_limit, next_reset, 'user_limit'::text;
    return;
  end if;
  if total_used >= p_site_limit then
    return query select false, user_used, p_user_limit, next_reset, 'site_limit'::text;
    return;
  end if;
  update public.ai_assistant_usage set attempts = attempts + 1
    where user_id = p_user_id and kind = p_kind and usage_date = day_key;
  update public.ai_assistant_budget set attempts = attempts + 1 where kind = p_kind and usage_date = day_key;
  return query select true, user_used + 1, p_user_limit, next_reset, 'allowed'::text;
end;
$$;
revoke all on function public.consume_ai_assistant_attempt(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_assistant_attempt(uuid, text, integer, integer) to service_role;
