-- How many months a client keeps what was said in chats. Null keeps everything. erased_to = how far the cleaning has come.
alter table workspaces add column keep_months int check (keep_months between 3 and 120), add column erased_to timestamptz;
