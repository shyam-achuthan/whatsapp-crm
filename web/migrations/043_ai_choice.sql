-- Each brand chooses who answers: the provider, and one of its models. The key stays in ai_key_enc and always belongs to ai_provider.
-- No model means the default for this installation.
alter table workspaces add column ai_provider text not null default 'claude' check (ai_provider in ('claude','openai','google','vertex','openrouter'));
alter table workspaces add column ai_model text;
-- The first sign-in was named after what companies used to be called here.
update users set name = 'Company admin' where name = 'Agency admin' and is_agency_admin;
