-- Finds old hand-over notes to clear without reading every event.
create index on conversation_events (workspace_id, at) where kind in ('transfer','handover') and note <> '';
