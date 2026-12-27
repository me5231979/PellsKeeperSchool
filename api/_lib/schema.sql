-- Online booking for Pells Keeper School. Safe to run again: it only adds what is missing.
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  hold_hours int not null default 12 check (hold_hours between 1 and 72),
  no_answer text not null default 'keep' check (no_answer in ('keep', 'release')), -- what happens to a hold Laurie never answers
  open_spots int not null default 5 check (open_spots between 1 and 20),           -- keepers in an hour she just calls "open"
  skip_sunday date,       -- the Sunday email Laurie chose to skip
  sunday_done date,       -- the last Sunday the email was handled
  last_n int not null default 10 -- the last short number given to a request
);
alter table settings add column if not exists last_n int not null default 10;
insert into settings (id) values (1) on conflict do nothing;

create table if not exists slots (
  id text primary key,
  starts_at timestamptz not null,
  level text not null check (level in ('yellow', 'red', 'black', 'all')),
  label text, note text, price text,
  place text,                                          -- empty until Laurie gives one; nothing is confirmed without it
  minutes int not null default 60 check (minutes between 15 and 480),
  version int not null default 0,                      -- goes up when the time or place changes, so calendars take the update
  spots int not null check (spots between 0 and 40),   -- how many this site may fill
  closed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists slots_starts on slots (starts_at);

create table if not exists bookings (
  id text primary key,
  seq bigint generated always as identity, -- who came first
  slot_id text not null references slots (id) on delete cascade,
  status text not null check (status in ('held','confirmed','waiting','offered','declined','released','cancelled','passed')),
  n int,                   -- the short number Laurie answers with by text
  parent text, phone text, email text,
  texts boolean not null default false, -- this family said yes to texts about this booking
  keeper text not null,
  grade text,
  added_by text not null default 'parent' check (added_by in ('parent', 'laurie')),
  idem text unique,
  answer_by timestamptz,  -- held: when no answer counts as an answer
  nudged_at timestamptz,  -- held: when Laurie was reminded
  offer_until timestamptz,
  reason text,
  created_at timestamptz not null,
  changed_at timestamptz not null
);
-- Has the family used the link we mailed them? 'asked': the spot is held while they do. 'no': on the waitlist, asked when a spot opens
alter table bookings add column if not exists proof text not null default 'yes' check (proof in ('yes', 'asked', 'no'));
alter table bookings add column if not exists weekly boolean not null default false; -- ticked the Sunday email, added once the address is proven
create index if not exists bookings_slot on bookings (slot_id, status);
-- One keeper can't hold two spots in the same session, however fast someone taps
create unique index if not exists bookings_once on bookings (slot_id, (coalesce(email, phone)), lower(keeper))
  where status in ('held','confirmed','waiting','offered') and added_by = 'parent';

create table if not exists outbox (
  id bigint generated always as identity primary key,
  channel text not null default 'email' check (channel in ('email', 'text')),
  kind text not null,
  once text unique,       -- a message with the same "once" is never written twice
  booking_id text,
  to_addr text not null, subject text, body_text text not null, body_html text,
  calendar text, calendar_method text,
  unsub text,
  status text not null default 'queued' check (status in ('queued','sending','sent','standin','failed','skipped')),
  tries int not null default 0,
  next_try timestamptz not null,
  error text,
  created_at timestamptz not null, sent_at timestamptz
);
create index if not exists outbox_due on outbox (next_try) where status in ('queued', 'sending');

-- Phones that have texted the booking number or said yes to texts
create table if not exists phones (
  phone text primary key,  -- +14105550123
  keeper text, grade text, parent text, email text, -- so a family that texts again isn't asked twice
  stopped_at timestamptz,  -- they texted STOP. Kept, so nothing texts them again
  talk text, talk_data jsonb, talk_until timestamptz, -- what the last question was
  used_at timestamptz not null
);
-- Every text that comes in, once. The words are dropped after a day
create table if not exists inbound (
  sid text primary key, phone text not null, at timestamptz not null, body text
);

create table if not exists families (
  email text primary key,
  id text unique not null default replace(gen_random_uuid()::text, '-', ''), -- what the stop link carries, so an address never sits in a web address
  added_by text not null,
  added_at timestamptz not null,
  unsub_at timestamptz    -- kept, so pasting the list again never brings someone back
);

-- Laurie's sign-in links: each works once, for half an hour. Only a scrambled copy is kept
create table if not exists signins (h text primary key, until timestamptz not null);

create table if not exists limits (
  k text not null, slice bigint not null, n int not null,
  primary key (k, slice)
);

create table if not exists heartbeat (id int primary key default 1 check (id = 1), at timestamptz);
insert into heartbeat (id) values (1) on conflict do nothing;
