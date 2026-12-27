-- True once WhatsApp itself has shown this number and this person together. A number someone typed or claimed is only a note until then.
alter table contacts add column wa_proven boolean not null default false;
