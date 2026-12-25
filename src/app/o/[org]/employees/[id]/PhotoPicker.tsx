"use client";
// Profile photo: tap the picture to choose or take a photo; it uploads straight away.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { Avatar } from "@/ui/core";
import { employeePhotoAction } from "../actions";

// Shrink to a 512 px square-ish JPEG on the device first: phone photos are several MB.
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 512 / Math.min(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const side = Math.min(w, h), c = document.createElement("canvas"); c.width = side; c.height = side;
    c.getContext("2d")!.drawImage(bmp, (side - w) / 2, (side - h) / 2, w, h);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.86));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

export function PhotoPicker({ slug, id, name, src, editable }: { slug: string; id: string; name: string; src: string | null; editable: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  if (!editable) return <Avatar name={name} size={72} src={src} />;
  const send = (remove: boolean, file?: File) => start(async () => {
    const fd = new FormData(); if (file) fd.set("photo", await shrink(file));
    const r = await employeePhotoAction(slug, id, remove, remove ? null : fd);
    setMsg(r?.ok ? null : r?.message ?? "Could not save the photo."); router.refresh();
  });
  return (
    <div className="flex flex-col items-center gap-1 shrink-0">
      <button type="button" onClick={() => input.current?.click()} disabled={pending} className="relative group rounded-full" aria-label={src ? "Change photo" : "Add photo"}>
        <Avatar name={name} size={72} src={src} />
        <span className={`absolute inset-0 rounded-full grid place-items-center bg-black/45 text-white transition ${pending ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}><Camera size={20} /></span>
        <span className="absolute -bottom-0.5 -right-0.5 size-6 rounded-full bg-accent text-white grid place-items-center ring-2 ring-surface"><Camera size={12} /></span>
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) send(false, f); }} />
      {src && <button type="button" className="text-[11.5px] text-ink-3 hover:text-danger" disabled={pending} onClick={() => send(true)}>Remove</button>}
      {pending && <span className="text-[11.5px] text-ink-3">Saving…</span>}
      {msg && <span className="text-[11.5px] text-danger max-w-[120px] text-center" role="alert">{msg}</span>}
    </div>
  );
}
