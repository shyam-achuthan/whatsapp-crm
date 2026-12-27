-- Sign-in codes from an authenticator app. totp_at is empty until the first code has been checked.
alter table users add column totp_enc text, add column totp_at timestamptz, add column totp_step bigint not null default 0, add column spare_codes text[] not null default '{}';
-- Admins without codes can work in chats but not change settings.
alter table workspaces add column admin_codes boolean not null default false;
-- So people can see where they're signed in, and end it.
alter table sessions add column id uuid not null default gen_random_uuid() unique, add column created_at timestamptz not null default now(), add column seen_at timestamptz not null default now(), add column device text not null default '';
