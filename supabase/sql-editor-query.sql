create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'order_status') then
    create type public.order_status as enum ('pending','processing','paid','shipped','delivered','cancelled');
  end if;

  if not exists (select 1 from pg_type where typname = 'payment_method') then
    create type public.payment_method as enum ('payment-link');
  end if;

  if not exists (select 1 from pg_type where typname = 'support_conversation_status') then
    create type public.support_conversation_status as enum ('open', 'pending', 'resolved');
  end if;

  if not exists (select 1 from pg_type where typname = 'support_sender_type') then
    create type public.support_sender_type as enum ('customer', 'admin');
  end if;
end $$;

-- "system" sender type for automated messages (e.g. the instant "a support
-- person will be with you shortly" greeting). Must run as a bare top-level
-- statement — ALTER TYPE ... ADD VALUE cannot run inside a DO block/function
-- body (it errors on the implicit subtransaction), so it can't join the enum
-- creation block above. IF NOT EXISTS makes it safe to re-run this script.
alter type public.support_sender_type add value if not exists 'system';

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.generate_ticket_code()
returns text
language plpgsql
set search_path = public
as $$
begin
  return 'TKT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
end;
$$;

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  image text,
  path text not null unique,
  coming_soon boolean not null default false,
  base_price numeric(12,2) not null default 0 check (base_price >= 0),
  source text not null default 'admin' check (source in ('default','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  wallet_address text not null,
  item_name text not null,
  collection_name text not null,
  size text,
  color text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  total numeric(12,2) not null check (total >= 0),
  image text,
  payment_method public.payment_method not null default 'payment-link',
  status public.order_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivery_full_name text not null,
  delivery_email text not null,
  delivery_phone text not null,
  delivery_address text not null,
  delivery_city text not null,
  delivery_state text not null,
  delivery_postal_code text not null,
  delivery_country text not null,
  redspeed_recipient_city_code text,
  redspeed_recipient_town_id integer,
  redspeed_delivery_fee numeric(12,2),
  redspeed_waybill_number text,
  redspeed_tracking_status text,
  redspeed_last_tracking_at timestamptz,
  redspeed_shipment_payload jsonb
);

create table if not exists public.checkout_sessions (
  order_id text primary key,
  session_id text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Every AI mockup generated on the Kitchen (Identity Engineering) page is
-- saved here automatically, so a customer can revisit, order, or tweak a
-- past design later — not just the one currently on screen. order_id is
-- filled in once (if ever) the customer actually buys that exact design.
create table if not exists public.custom_generations (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  front_image_url text not null,
  back_image_url text not null,
  clothing_type text not null,
  base_color text not null,
  fit text not null,
  branding_style text not null,
  placement text not null,
  design_prompt text not null,
  price numeric(12,2) not null check (price >= 0),
  order_id text references public.orders(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.orders add column if not exists redspeed_recipient_city_code text;
alter table public.orders add column if not exists redspeed_recipient_town_id integer;
alter table public.orders add column if not exists redspeed_delivery_fee numeric(12,2);
alter table public.orders add column if not exists redspeed_waybill_number text;
alter table public.orders add column if not exists redspeed_tracking_status text;
alter table public.orders add column if not exists redspeed_last_tracking_at timestamptz;
alter table public.orders add column if not exists redspeed_shipment_payload jsonb;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique default public.generate_ticket_code(),
  name text not null,
  email text not null,
  message text not null,
  wallet_address text,
  status text not null default 'open' check (status in ('open','in_progress','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  order_id text references public.orders(id) on delete set null,
  subject text,
  status public.support_conversation_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_conversations_subject_length check (subject is null or length(subject) <= 200)
);

alter table public.support_conversations drop constraint if exists support_conversations_subject_length;
alter table public.support_conversations add constraint support_conversations_subject_length
  check (subject is null or length(subject) <= 200);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  sender_type public.support_sender_type not null,
  sender_wallet text,
  message text,
  attachment_path text,
  attachment_mime_type text,
  attachment_size_bytes integer,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint support_messages_message_length check (message is null or length(message) <= 4000),
  constraint support_messages_message_not_empty check (message is null or length(trim(message)) > 0),
  constraint support_messages_has_content check (
    (message is not null and length(trim(message)) > 0) or attachment_path is not null
  )
);

-- Voice messages were removed from the support chat feature before launch;
-- clean up the earlier columns/constraint/type if an older run of this
-- script already created them. No-ops on a fresh install.
alter table public.support_messages drop constraint if exists support_messages_content_by_type;
alter table public.support_messages drop column if exists message_type;
alter table public.support_messages drop column if exists audio_path;
alter table public.support_messages drop column if exists audio_mime_type;
alter table public.support_messages drop column if exists audio_duration_seconds;
alter table public.support_messages drop column if exists audio_size_bytes;
drop type if exists public.support_message_type;

-- Image attachments: add the columns and relax `message` back to nullable
-- (an earlier version of this script made it NOT NULL) so an image can be
-- sent with no caption. No-ops on a fresh install.
alter table public.support_messages add column if not exists attachment_path text;
alter table public.support_messages add column if not exists attachment_mime_type text;
alter table public.support_messages add column if not exists attachment_size_bytes integer;

do $$
begin
  alter table public.support_messages alter column message drop not null;
exception when others then
  null;
end $$;

alter table public.support_messages drop constraint if exists support_messages_message_check;
alter table public.support_messages drop constraint if exists support_messages_message_length;
alter table public.support_messages add constraint support_messages_message_length
  check (message is null or length(message) <= 4000);
alter table public.support_messages drop constraint if exists support_messages_message_not_empty;
alter table public.support_messages add constraint support_messages_message_not_empty
  check (message is null or length(trim(message)) > 0);
alter table public.support_messages drop constraint if exists support_messages_has_content;
alter table public.support_messages add constraint support_messages_has_content
  check ((message is not null and length(trim(message)) > 0) or attachment_path is not null);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid references public.collections(id) on delete set null,
  name text not null,
  description text,
  image text,
  price numeric(12,2) not null check (price >= 0),
  in_stock boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No-op on a fresh install (already in the CREATE TABLE above); needed to
-- reconcile a database created before the out-of-stock toggle existed.
alter table public.products add column if not exists in_stock boolean not null default true;

create table if not exists public.users_profile (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  wallet_address text unique not null,
  mockup_trials_used integer not null default 0,
  mockup_access_paid boolean not null default false,
  mockup_access_paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_collections_source on public.collections(source);
create index if not exists idx_orders_wallet_address on public.orders(wallet_address);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_created_at on public.orders(created_at desc);
create index if not exists idx_checkout_sessions_session_id on public.checkout_sessions(session_id);
create index if not exists idx_checkout_sessions_created_at on public.checkout_sessions(created_at desc);
create index if not exists idx_support_tickets_created_at on public.support_tickets(created_at desc);
create index if not exists idx_support_conversations_wallet_address on public.support_conversations(wallet_address);
create index if not exists idx_support_conversations_status on public.support_conversations(status);
create index if not exists idx_support_conversations_created_at on public.support_conversations(created_at desc);
create index if not exists idx_support_messages_conversation_id on public.support_messages(conversation_id);
create index if not exists idx_support_messages_created_at on public.support_messages(created_at desc);
-- Composite index so the conversation-list "last message" preview query
-- (WHERE conversation_id IN (...) ORDER BY created_at DESC) can be satisfied
-- per-conversation from the index instead of sorting a broad row set.
create index if not exists idx_support_messages_conversation_created on public.support_messages(conversation_id, created_at desc);
create index if not exists idx_custom_generations_wallet_address on public.custom_generations(wallet_address);
create index if not exists idx_custom_generations_created_at on public.custom_generations(created_at desc);

drop trigger if exists trg_collections_updated_at on public.collections;
create trigger trg_collections_updated_at
before update on public.collections
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
before update on public.orders
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_checkout_sessions_updated_at on public.checkout_sessions;
create trigger trg_checkout_sessions_updated_at
before update on public.checkout_sessions
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_support_tickets_updated_at on public.support_tickets;
create trigger trg_support_tickets_updated_at
before update on public.support_tickets
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_support_conversations_updated_at on public.support_conversations;
create trigger trg_support_conversations_updated_at
before update on public.support_conversations
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
before update on public.products
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_users_profile_updated_at on public.users_profile;
create trigger trg_users_profile_updated_at
before update on public.users_profile
for each row execute procedure public.set_updated_at();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'support_messages'
  ) then
    alter publication supabase_realtime add table public.support_messages;
  end if;
end $$;

alter table public.collections enable row level security;
alter table public.orders enable row level security;
alter table public.checkout_sessions enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;
alter table public.products enable row level security;
alter table public.users_profile enable row level security;
alter table public.custom_generations enable row level security;

drop policy if exists collections_public_read on public.collections;
create policy collections_public_read
on public.collections
for select
using (true);

drop policy if exists products_public_read on public.products;
create policy products_public_read
on public.products
for select
using (true);

drop policy if exists orders_public_read on public.orders;
create policy orders_public_read
on public.orders
for select
to anon, authenticated
using (true);

drop policy if exists checkout_sessions_no_public_access on public.checkout_sessions;
create policy checkout_sessions_no_public_access
on public.checkout_sessions
for all
to anon, authenticated
using (false)
with check (false);

-- No Supabase-auth identity exists to key RLS off (wallet auth is a signed
-- HMAC cookie verified in Express). All support chat access is mediated by
-- the server's service-role key, which enforces ownership/admin checks.
drop policy if exists support_conversations_no_public_access on public.support_conversations;
create policy support_conversations_no_public_access
on public.support_conversations
for all
to anon, authenticated
using (false)
with check (false);

drop policy if exists support_messages_no_public_access on public.support_messages;
create policy support_messages_no_public_access
on public.support_messages
for all
to anon, authenticated
using (false)
with check (false);

-- Same reasoning as support chat above — server-mediated only.
drop policy if exists custom_generations_no_public_access on public.custom_generations;
create policy custom_generations_no_public_access
on public.custom_generations
for all
to anon, authenticated
using (false)
with check (false);

drop policy if exists orders_public_insert on public.orders;
create policy orders_public_insert
on public.orders
for insert
to anon, authenticated
with check (
  wallet_address is not null
  and length(trim(wallet_address)) >= 8
  and item_name is not null
  and length(trim(item_name)) > 0
  and collection_name is not null
  and length(trim(collection_name)) > 0
  and color is not null
  and length(trim(color)) > 0
  and quantity > 0
  and unit_price >= 0
  and total >= 0
  and delivery_full_name is not null
  and delivery_email is not null
  and delivery_phone is not null
  and delivery_address is not null
  and delivery_city is not null
  and delivery_state is not null
  and delivery_postal_code is not null
  and delivery_country is not null
);

drop policy if exists support_tickets_public_insert on public.support_tickets;
create policy support_tickets_public_insert
on public.support_tickets
for insert
to anon, authenticated
with check (
  name is not null
  and length(trim(name)) > 0
  and email is not null
  and length(trim(email)) > 0
  and position('@' in email) > 1
  and message is not null
  and length(trim(message)) > 0
  and (wallet_address is null or length(trim(wallet_address)) >= 8)
  and status in ('open', 'in_progress', 'closed')
);

insert into public.collections (slug, name, description, image, path, coming_soon, base_price, source)
values
  ('hate', 'Hate Collection', 'Limited edition drops engineered for bold identities and unapologetic self-expression', '/hate.png', '/collections/hate', false, 0.10, 'default'),
  ('manga', 'Manga Collection', 'Anime-inspired graphics and vibrant colors. Launching soon.', '/locomotive_logo.png', '/collections/manga', true, 54.99, 'default')
on conflict (slug) do update
set
  name = excluded.name,
  description = excluded.description,
  image = excluded.image,
  path = excluded.path,
  coming_soon = excluded.coming_soon,
  base_price = excluded.base_price,
  source = excluded.source,
  updated_at = now();