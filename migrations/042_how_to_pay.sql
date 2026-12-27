-- How customers pay this business: a UPI ID, bank details or a link. Goes along when someone presses Ask for payment.
alter table workspaces add column pay_details text not null default '';
