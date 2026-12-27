"use client";
import { addCoaching } from "@/app/actions/review";
import { Form } from "@/components/ui";
export const NoteForm = ({ user, name, chats }: { user: string; name: string; chats: { id: string; label: string }[] }) => <Form action={addCoaching} submit="Send note" reset><input type="hidden" name="user" value={user} />
  <label className="field"><span>One thing to try next week</span><textarea className="input" name="body" rows={3} maxLength={2000} required /><small>{name} sees this on their dashboard. Customers and other agents never do.</small></label>
  {chats.length > 0 && <label className="field"><span>About a chat</span><select className="input" name="chat"><option value="">No particular chat</option>{chats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}</Form>;
