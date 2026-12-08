"use client";
import { ActionForm, SubmitButton, fieldError, type ActionResult } from "@/ui/forms";

export function DecisionForm({ action }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult> }) {
  return (
    <ActionForm action={action} render={(s) => (
      <div className="space-y-3">
        <fieldset className="space-y-1.5"><legend className="text-[13px] font-medium mb-1">Decision</legend>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="radio" name="decision" value="approve" defaultChecked /> Approve</label>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="radio" name="decision" value="changes" /> Send back for changes</label>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="radio" name="decision" value="reject" /> Reject</label>
        </fieldset>
        <div><label htmlFor="dc-comment" className="text-[13px] font-medium">Comment</label>
          <textarea id="dc-comment" name="comment" rows={3} className="input mt-1" placeholder="Required when rejecting or sending back" aria-invalid={!!fieldError(s, "comment")} />
          {fieldError(s, "comment") && <p className="text-danger text-[12.5px] mt-1">{fieldError(s, "comment")}</p>}</div>
        <SubmitButton>Record decision</SubmitButton>
      </div>
    )} />
  );
}
