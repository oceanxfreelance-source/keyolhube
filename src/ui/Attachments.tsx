// Attachment list + upload form for any record. Files are served only through the permission-checked route.
import { Paperclip } from "lucide-react";
import { attachAction, removeAttachmentAction } from "@/app/o/[org]/attachments-actions";
import type { SubjectType } from "@/modules/attachments/service";
import { ActionButton } from "./ConfirmButton";
import { Card } from "./core";
import { UploadForm } from "./UploadForm";

type Row = { a: { id: string; fileId: string; kind: string; label: string | null; createdAt: Date }; name: string; size: number; by: string | null };
export function Attachments({ slug, type, subjectId, rows, canUpload, kinds, title = "Attachments" }: { slug: string; type: SubjectType; subjectId: string; rows: Row[]; canUpload: boolean; kinds?: { value: string; label: string }[]; title?: string }) {
  return (
    <Card title={title} description="PDF or images, up to 4 MB.">
      {rows.length === 0 ? <p className="text-[13px] text-ink-3 mb-3">No files yet.</p> : (
        <ul className="space-y-2 mb-4">{rows.map((r) => (
          <li key={r.a.id} className="flex items-start justify-between gap-2 text-[13px]">
            <span className="min-w-0"><Paperclip size={13} className="inline mr-1 text-ink-3" /><a className="link break-all" href={`/api/orgs/${slug}/files/${r.a.fileId}`} target="_blank" rel="noopener">{r.a.label || r.name}</a>
              <span className="block text-[11.5px] text-ink-3">{kinds?.find((k) => k.value === r.a.kind)?.label ?? r.a.kind} · {Math.max(1, Math.round(r.size / 1024))} KB · {r.by}</span></span>
            {canUpload && <ActionButton label="Remove" className="btn btn-sm btn-ghost" confirm="Remove this file?" action={removeAttachmentAction.bind(null, slug, r.a.id)} />}
          </li>))}</ul>
      )}
      {canUpload && <UploadForm action={attachAction.bind(null, slug, type, subjectId)} kinds={kinds} />}
    </Card>
  );
}
