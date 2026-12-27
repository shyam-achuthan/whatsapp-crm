import type { Provider } from "./models";
export type Role = "owner" | "admin" | "agent";
export interface Workspace {
  id: string; name: string; slug: string; domain: string | null; brand_name: string; brand_color: string; logo_file: string | null;
  vertical: string; currency: string; timezone: string; dial_code: string; reasons: string[]; connected_at: Date | null; active: boolean; wa_mode: "simulator" | "cloud";
  wa_waba_id: string | null; wa_token_enc: string | null; wa_app_secret_enc: string | null;
  wa_verify_token: string; ai_enabled: boolean; ai_instructions: string; ai_key_enc: string | null; ai_provider: Provider; ai_model: string | null; auto_create_deal: boolean; visibility: "all" | "group" | "own"; mask_numbers: boolean; goes_out: boolean; push_details: boolean; visit_template_id: string | null; pay_template_id: string | null; order_template_id: string | null; shopify_secret_enc: string | null; hidden: string[]; ai_cap: string | null; ai_cap_alerted: string | null;
  handoff_message: string; hours_start: number; hours_end: number; work_days: number[]; send_rate: number; created_at: Date;
  hook_ok_at: Date | null; hook_bad_at: Date | null; hook_bad_n: number; templates_at: Date | null; admin_codes: boolean; keep_months: number | null; pay_details: string;
}
export interface Contact {
  lead_at?: Date | null;
  id: string; workspace_id: string; name: string; wa_id: string | null; wa_user_id: string | null; wa_proven: boolean; username: string | null; email: string | null;
  company: string | null; notes: string; tags: string[]; opt_in: "unknown" | "opted_in" | "opted_out"; opt_in_at: Date | null; opt_in_source: string | null;
  source: string; lead_source: string; lead_auto: boolean; timezone: string | null; created_at: Date;
  /** The number this chat uses, when it isn't their main one. */ reach?: string | null;
}
export interface Conversation {
  way_id: string | null;
  id: string; workspace_id: string; contact_id: string; status: "open" | "closed"; assignee_id: string | null; ai_on: boolean; needs_human: boolean;
  handoff_reason: string | null; unread: number; preview: string; last_message_at: Date; last_inbound_at: Date | null;
  /** number: what the customer writes to. owner: who they deal with. assignee: who must reply now. */
  number_id: string; team_id: string; owner_id: string | null; waiting_since: Date | null; target_at: Date | null; due_at: Date | null; warn_at: Date | null;
  escalated_at: Date | null; missed_by: string[]; misses: string[]; late: boolean; promises: number; promised: boolean;
}
export interface Team {
  id: string; workspace_id: string; name: string; is_default: boolean; first_reply_mins: number; next_reply_mins: number; cover_mins: number; clock: "hours" | "always";
  prefer_online: boolean; sign_replies: boolean; ask_solved: boolean; holding_message: string; overflow_team_id: string | null;
}
export interface PhoneLine {
  id: string; workspace_id: string; label: string; phone_number_id: string | null; display_phone: string | null; team_id: string; owner_id: string | null;
  is_default: boolean; active: boolean; health: "ok" | "down"; health_note: string | null; quality: string | null; meta_status: string | null;
}
export type Sender = "customer" | "agent" | "ai" | "bot" | "broadcast" | "api";
export interface Message {
  id: string; seq: string; workspace_id: string; conversation_id: string; direction: "in" | "out" | "note"; sender: Sender; author_id: string | null; kind: string;
  body: string; payload: any; media_file: string | null; media_mime: string | null; media_name: string | null; transcript: string | null; wa_message_id: string | null;
  status: string; error: string | null; broadcast_id: string | null; on_behalf_of: string | null; signed_as: string | null; created_at: Date;
}
export interface Template { id: string; name: string; language: string; category: string; status: string; body: string; variable_count: number; supported: boolean; buttons: string[]; /** Opens with a file that someone has to choose. */ header: "IMAGE" | "VIDEO" | "DOCUMENT" | null; /** Sent when nobody chooses another one. */ file: string | null; file_name: string | null; file_mime: string | null }
export type Trigger = "first_message" | "keyword" | "outside_hours" | "no_reply";
export type Action =
  | { type: "send_text"; text: string }
  | { type: "send_buttons"; text: string; buttons: string[] }
  | { type: "send_template"; template_id: string; variables: string[] }
  | { type: "add_tag"; tag: string }
  | { type: "handoff" };
export interface Automation { id: string; name: string; enabled: boolean; trigger: Trigger; keywords: string[]; delay_hours: number; actions: Action[] }
