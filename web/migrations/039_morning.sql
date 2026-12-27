-- One alert a day for people who run the business. Off unless they switch it on.
alter table memberships add column morning boolean not null default false;
alter table memberships add column morning_told date;
