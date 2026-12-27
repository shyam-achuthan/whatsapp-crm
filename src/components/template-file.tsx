import type { Template } from "@/lib/types";

const ASK = { IMAGE: ["Picture", "image/jpeg,image/png", "JPG or PNG, up to 5 MB."], VIDEO: ["Video", "video/mp4", "MP4, up to 16 MB."], DOCUMENT: ["Document", "application/pdf", "PDF, up to 16 MB. They see the file's name."] } as const;
/** The file a template opens with. */
export function TemplateFile({ t, note, onName }: { t: Pick<Template, "header" | "file_name">; note?: string; onName?: (n: string) => void }) {
  if (!t.header) return null;
  const [label, accept, hint] = ASK[t.header];
  return <label className="field"><span>{label}</span><input className="input" type="file" name="file" accept={accept} required={!t.file_name} onChange={(e) => onName?.(e.target.files?.[0]?.name ?? "")} /><small>{t.file_name && <>Leave empty to send <strong>{t.file_name}</strong>. </>}{hint}{note && ` ${note}`}</small></label>;
}
