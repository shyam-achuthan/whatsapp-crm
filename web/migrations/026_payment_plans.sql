-- Several payments with a date each. The deal's own date is always the first one that isn't covered yet, so every reminder and list keeps working.
create table dues (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade, deal_id uuid not null references deals on delete cascade,
  amount numeric(14,2) not null check (amount > 0), due_on date not null
);
create index on dues (deal_id, due_on);
create index on dues (workspace_id);
create function next_due() returns trigger language plpgsql as $$
declare d uuid := coalesce(new.deal_id, old.deal_id);
begin
  if exists (select 1 from dues where deal_id = d) then
    update deals set balance_due_on = (select due_on from (select due_on, sum(amount) over (order by due_on, id) as so_far from dues where deal_id = d) x
      where so_far > coalesce((select sum(amount) from payments where deal_id = d), 0) order by so_far limit 1) where id = d;
  end if;
  return null;
end $$;
create trigger payments_next_due after insert or update or delete on payments for each row execute function next_due();
create trigger dues_next_due after insert or update or delete on dues for each row execute function next_due();
