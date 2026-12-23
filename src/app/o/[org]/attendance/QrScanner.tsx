"use client";
// In-app office QR scanner. Uses the phone's live camera only (no photo upload), reads the office
// code, and asks the server for a short-lived scan pass for this person. Then the person swipes.
import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, QrCode, X } from "lucide-react";
import { SwipeToConfirm } from "@/ui/SwipeToConfirm";
import { checkInAction, checkOutAction, startScanAction } from "./actions";

const PREFIX = "OXHR:";
export function QrScanner({ slug, checkedIn }: { slug: string; checkedIn: boolean }) {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), stream = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "scanning" | "done" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null), [pass, setPass] = useState<string | null>(null);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => stop, []);

  async function start() {
    setMsg(null); setState("starting");
    const p = await startScanAction(slug);
    if (!p.ok) { setMsg(p.message); setState("error"); return; }
    setPass(p.pass);
    if (!navigator.mediaDevices?.getUserMedia) { setMsg("This browser cannot open the camera. Use Chrome or Safari on your phone."); setState("error"); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    } catch { setMsg("Camera permission was refused. Allow camera access for this site and try again."); setState("error"); return; }
    const v = video.current!; v.srcObject = stream.current; v.setAttribute("playsinline", "true"); await v.play().catch(() => {});
    setState("scanning");
    const started = Date.now();
    const tick = () => {
      if (!stream.current) return;
      if (Date.now() - started > 90_000) { stop(); setMsg("No office code found. Tap Scan office QR to try again."); setState("error"); return; }
      const c = canvas.current!, w = v.videoWidth, h = v.videoHeight;
      if (w && h) {
        const scale = Math.min(1, 640 / Math.max(w, h));
        c.width = Math.round(w * scale); c.height = Math.round(h * scale);
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const r = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
        if (r?.data) {
          if (r.data.startsWith(PREFIX)) { stop(); setCode(r.data.slice(PREFIX.length).trim()); setState("done"); return; }
          setMsg("That is not the office check-in code.");
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  if (state === "done" && code) return (
    <div className="space-y-3">
      <SwipeToConfirm label={checkedIn ? "Swipe to check out" : "Swipe to check in"} tone={checkedIn ? "neutral" : "accent"} action={(checkedIn ? checkOutAction : checkInAction).bind(null, slug, code, pass)} />
      <p className="flex items-center gap-1.5 text-[12.5px] text-success"><QrCode size={15} /> Office QR code scanned. Swipe now; the scan is valid for 2 minutes.</p>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className={state === "scanning" ? "relative rounded-xl overflow-hidden bg-black aspect-square max-w-xs" : "hidden"}>
        <video ref={video} muted playsInline className="w-full h-full object-cover" />
        <div className="absolute inset-8 border-2 border-white/80 rounded-xl pointer-events-none" />
        <button type="button" onClick={() => { stop(); setState("idle"); }} className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1.5" aria-label="Close camera"><X size={16} /></button>
      </div>
      <canvas ref={canvas} className="hidden" />
      {state !== "scanning" && <button type="button" className="btn btn-primary w-full justify-center" onClick={start} disabled={state === "starting"}><Camera size={16} /> {state === "starting" ? "Opening camera…" : "Scan office QR"}</button>}
      {state === "scanning" && <p className="text-[12.5px] text-ink-3">Point the camera at the QR code on the office screen.</p>}
      {msg && <p className={`text-[12.5px] ${state === "error" ? "text-danger" : "text-ink-3"}`} role="status">{msg}</p>}
    </div>
  );
}
