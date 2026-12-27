-- An order the customer cancelled stays on the to-do list until someone has really stopped it.
alter table bookings add column stop boolean not null default false;
create index on bookings (workspace_id) where stop;
-- Deals named after a hidden phone number gave the number away.
update deals d set title = 'Enquiry ending ' || right(c.wa_id, 4) from contacts c where c.id = d.contact_id and d.title = c.wa_id;
