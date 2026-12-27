-- A visit we called off when the customer couldn't be messaged stays on the call list until someone has told them.
alter table bookings add column tell boolean not null default false;
-- Yearly policies, services and repeat orders: a won deal can open the next one by itself.
alter table deals add column renew_on date;
create index on deals (renew_on) where renew_on is not null;
-- Money nobody planned for is due with the last part, so raising a deal's value can't lose the reminder.
create function plan_due(deal uuid) returns void language plpgsql as $$
begin
  if exists (select 1 from dues where deal_id = deal) then
    update deals set balance_due_on = coalesce((select due_on from (select due_on, id, sum(amount) over (order by due_on, id) as so_far from dues where deal_id = deal) x
        where so_far > coalesce((select sum(amount) from payments where deal_id = deal), 0) order by due_on, id limit 1),
      case when value > coalesce((select sum(amount) from payments where deal_id = deal), 0) then (select max(due_on) from dues where deal_id = deal) end) where id = deal;
  end if;
end $$;
create or replace function next_due() returns trigger language plpgsql as $$ begin perform plan_due(coalesce(new.deal_id, old.deal_id)); return null; end $$;
create function value_due() returns trigger language plpgsql as $$ begin perform plan_due(new.id); return null; end $$;
create trigger deals_value_due after update of value on deals for each row when (old.value is distinct from new.value) execute function value_due();
