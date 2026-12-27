"use client";
import { saveSpend } from "@/app/actions/bookings";
import { Form, ModalButton } from "@/components/ui";
export const SpendButton = ({ source, month, amount, label }: { source: string; month: string; amount: number | null; label: string }) => <ModalButton className="btn" label={label} title={`Spent on ${source}`}>{(close) => <Form action={saveSpend} onDone={close}><input type="hidden" name="source" value={source} /><input type="hidden" name="month" value={month} /><label className="field"><span>Amount this month</span><input className="input" name="amount" inputMode="decimal" autoFocus defaultValue={amount ?? ""} /><small>Copy it from your ads account. Leave it empty to remove it.</small></label></Form>}</ModalButton>;
