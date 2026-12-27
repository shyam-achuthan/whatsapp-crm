-- Keys, webhooks and invite links outlive the person who made them, so it's written down who did.
alter table api_keys add column made_by uuid references users on delete set null;
alter table webhook_endpoints add column made_by uuid references users on delete set null;
alter table invites add column made_by uuid references users on delete cascade;
