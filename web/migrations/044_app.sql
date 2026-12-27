-- The phone app. Its alerts belong to one sign-in, so signing out, a new password or ending that sign-in from another device stops them too.
alter table push_devices add kind text not null default 'web' check (kind in ('web', 'app')), add session_id uuid references sessions (id) on delete cascade;
create index on push_devices (session_id);
alter table push_devices add check ((kind = 'app') = (session_id is not null));
