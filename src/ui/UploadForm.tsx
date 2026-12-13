"use client";
import { ActionForm, SubmitButton, type ActionResult } from "./forms";

export function UploadForm({ action, kinds }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; kinds?: { value: string; label: string }[] }) {
  return (
    <ActionForm action={action} resetOnSuccess render={() => (
      <div className="space-y-2">
        <input type="file" name="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="block text-[13px]" aria-label="File" />
        {kinds && <select name="kind" className="input" aria-label="Type of document">{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>}
        <input name="label" className="input" placeholder="Label (optional)" aria-label="Label" maxLength={200} />
        <SubmitButton className="btn btn-sm" pendingText="Uploading…">Upload</SubmitButton>
      </div>
    )} />
  );
}
