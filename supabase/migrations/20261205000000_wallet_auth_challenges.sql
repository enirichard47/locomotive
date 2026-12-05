-- Wallet login challenges need shared, single-use storage across Vercel instances.
create table if not exists public.wallet_auth_challenges (
  nonce text primary key,
  wallet_address text not null,
  expires_at timestamptz not null
);

create index if not exists wallet_auth_challenges_expires_at_idx
  on public.wallet_auth_challenges (expires_at);

alter table public.wallet_auth_challenges enable row level security;
