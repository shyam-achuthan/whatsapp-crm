-- on_duty is what the worker last saw, so it notices when someone comes in, however that happened: a switch, a phone, hours or leave ending.
-- hours holds seven entries from Sunday, each null or [start, end] in minutes. An end before the start runs past midnight.
alter table memberships add column on_duty boolean not null default true, add column hours jsonb, add column shift_on boolean, add column cover_told date;
create function in_hours(hours jsonb, zone text, at timestamptz) returns boolean language sql stable as $$
  select coalesce((case when t.s < t.e then x.m >= t.s and x.m < t.e else x.m >= t.s end), false) or coalesce(y.e <= y.s and x.m < y.e, false)
  from (select extract(dow from at at time zone zone)::int as d, (extract(hour from at at time zone zone) * 60 + extract(minute from at at time zone zone))::int as m) x,
    lateral (select (hours -> x.d ->> 0)::int as s, (hours -> x.d ->> 1)::int as e) t, lateral (select (hours -> ((x.d + 6) % 7) ->> 0)::int as s, (hours -> ((x.d + 6) % 7) ->> 1)::int as e) y $$;
