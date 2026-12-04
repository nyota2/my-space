-- My Space database (Supabase). Run this once in the Supabase SQL editor.
-- Row Level Security is on with no public policies: only the server (service role key) can read or write.

create table if not exists posts (
  id text primary key,
  author text not null,
  alias text not null,
  body text not null default '',
  topic text not null default 'other',
  status text not null default 'pending',      -- visible | pending | hidden | deleted
  danger text not null default 'none',         -- none | concern | urgent
  sisi_reply text not null default '',
  reply_count int not null default 0,
  hear_count int not null default 0,
  report_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists posts_feed on posts (status, created_at desc);
create index if not exists posts_author on posts (author, created_at desc);

create table if not exists replies (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  author text not null,
  alias text not null,
  body text not null default '',
  status text not null default 'pending',
  danger text not null default 'none',
  report_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists replies_post on replies (post_id, status, created_at);
create index if not exists replies_author on replies (author, created_at desc);

create table if not exists hears (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  author text not null,
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id text primary key,
  item_type text not null,
  item_id text not null,
  reason text not null default 'other',
  author text not null,
  created_at timestamptz not null default now()
);

create table if not exists cases (
  id text primary key,
  author text not null,
  alias text not null,
  org text not null,
  status text not null default 'open',
  last_from text not null default 'user',
  unread_user int not null default 0,
  unread_responder int not null default 0,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists cases_author on cases (author, last_at desc);
create index if not exists cases_last on cases (last_at desc);

create table if not exists messages (
  id text primary key,
  case_id text not null references cases(id) on delete cascade,
  sender text not null,                         -- user | responder
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_case on messages (case_id, created_at);

alter table posts enable row level security;
alter table replies enable row level security;
alter table hears enable row level security;
alter table reports enable row level security;
alter table cases enable row level security;
alter table messages enable row level security;

-- Only the server's service role may use these tables. The public (anon) key gets nothing.
grant usage on schema public to service_role;
grant select, insert, update, delete on posts, replies, hears, reports, cases, messages to service_role;
revoke all on posts, replies, hears, reports, cases, messages from anon, authenticated;
