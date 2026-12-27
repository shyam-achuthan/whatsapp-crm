"use client";
import { saveGame } from "@/app/actions/deals";
import { Form, ModalButton } from "@/components/ui";
import type { Rules } from "@/lib/game";
export function RulesButton({ rules }: { rules: Rules }) {
  const num = (n: "win" | "assist" | "rescue" | "cover" | "reply", l: string) => <label className="flex items-center justify-between gap-4"><span>{l}</span><input className="input w-24! text-right tabular-nums" type="number" min={0} max={1000} name={n} required defaultValue={rules[n]} /></label>;
  return <ModalButton label="Rules" title="Rules">{(close) => <Form action={saveGame} onDone={close}>
    <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="enabled" defaultChecked={rules.enabled} />Run the monthly game</label>
    <label className="flex items-start gap-2"><input type="checkbox" name="open_ranks" className="mt-1.5" defaultChecked={rules.open_ranks} /><span>Show everyone the full table<span className="hint block">When off, agents see the team goal and only their own score.</span></span></label>
    <fieldset className="flex flex-col gap-2"><legend className="mb-2 font-semibold">Points</legend>{num("win", "Win a deal")}{num("assist", "Help a colleague win a deal")}{num("rescue", "Answer a chat someone else missed")}{num("cover", "Cover a colleague's customer in time")}{num("reply", "Answer your own customer in time")}</fieldset>
    <label className="field"><span>Team goal: deals won this month (optional)</span><input className="input" type="number" min={1} name="team_goal" defaultValue={rules.team_goal ?? ""} placeholder="40" /></label>
    <label className="field"><span>Prize (optional)</span><input className="input" name="prize" maxLength={200} defaultValue={rules.prize} placeholder="Dinner for two" /></label>
    <p className="hint">Changes apply to the whole of this month. Finished months stay as they were.</p></Form>}</ModalButton>;
}
