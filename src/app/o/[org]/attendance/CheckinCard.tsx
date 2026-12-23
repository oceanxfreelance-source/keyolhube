import { QrCode, Wifi, WifiOff } from "lucide-react";
import { SwipeToConfirm } from "@/ui/SwipeToConfirm";
import { checkInAction, checkOutAction } from "./actions";
import { QrScanner } from "./QrScanner";

type Record_ = { checkIn: string | null; checkOut: string | null } | null;
/** The swipe control, shown on the Attendance page and after scanning the office QR code. */
export function CheckinSwipe({ slug, record, code, onWifi, needsQr, method }: { slug: string; record: Record_; code?: string | null; onWifi: boolean; needsQr: boolean; method: string }) {
  if (record?.checkOut) return <p className="text-[13.5px] text-ink-2">You checked out at <b className="num">{record.checkOut.slice(0, 5)}</b>. See you tomorrow.</p>;
  const out = !!record?.checkIn;
  // Off the office Wi-Fi, a QR office checks in through the in-app camera scanner only.
  if (!onWifi && (method === "qr" || needsQr)) return (
    <div className="space-y-2">
      <QrScanner slug={slug} checkedIn={out} />
      <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3"><WifiOff size={15} /> {method === "qr" ? "Scan the QR code on the office screen with this app. Works on mobile data." : "Not on the office Wi-Fi. Scan the office QR code with this app (works on mobile data), or connect to the Wi-Fi."}</p>
    </div>
  );
  const allowed = !!code || onWifi;
  const hint = code ? <><QrCode size={15} /> Office QR code scanned</>
    : onWifi ? <><Wifi size={15} /> Connected to the office Wi-Fi</>
    : <><WifiOff size={15} /> {method === "qr" ? "Scan the QR code on the office screen with your phone camera (works on mobile data)" : needsQr ? "Not on the office Wi-Fi. Connect to it, or scan the QR code at the office (works on mobile data)" : "Connect to the office Wi-Fi to check in (turn off mobile data)"}</>;
  return (
    <div className="space-y-3">
      <SwipeToConfirm label={out ? "Swipe to check out" : "Swipe to check in"} tone={out ? "neutral" : "accent"} disabled={!allowed}
        disabledText={method === "qr" ? "Scan the office QR code" : "Connect to the office Wi-Fi"}
        action={(out ? checkOutAction : checkInAction).bind(null, slug, code ?? null)} />
      <p className={`flex items-center gap-1.5 text-[12.5px] ${allowed ? "text-success" : "text-ink-3"}`}>{hint}</p>
    </div>
  );
}
