"use client";
import { keepTemplateFile } from "@/app/actions/settings";
import { TemplateFile } from "@/components/template-file";
import { Form, ModalButton, RunButton } from "@/components/ui";
import type { Template } from "@/lib/types";

export function KeepFile({ id, header, name, uses }: { uses: string[]; id: string; header: Template["header"]; name: string | null }) {
  const list = uses.length > 1 ? `${uses.slice(0, -1).join(", ")} and ${uses.at(-1)}` : uses[0];
  const remove = () => { const f = new FormData(); f.set("id", id); f.set("remove", "1"); return keepTemplateFile(null, f); };
  return <span className="flex gap-2">
    <ModalButton label={name ? "Replace file" : "Keep a file"} title="File for this template">{(close) => <Form action={keepTemplateFile} submit="Keep file" onDone={close}><input type="hidden" name="id" value={id} />
      <p className="text-muted">It goes out whenever nobody is there to choose one: booking questions, reminders and rules. Replace it when it changes, because it keeps being sent until then.</p>{name && list && <p>Sent now by <strong>{list}</strong>.</p>}<TemplateFile t={{ header, file_name: null }} /></Form>}</ModalButton>
    {name && <RunButton className="btn btn-danger" confirm={list ? `Remove this file? This template can't go out without it, so these stop: ${list}.` : "Remove this file? Nothing sends it by itself right now."} run={remove}>Remove</RunButton>}
  </span>;
}
