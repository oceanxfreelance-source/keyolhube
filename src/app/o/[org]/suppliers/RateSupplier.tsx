import Link from "next/link";
import { formatDate, Card } from "@/ui/core";
import { GenericForm } from "@/ui/GenericForm";
import type { purchaseRatings } from "@/modules/suppliers/performance";
import { rateSupplierAction } from "./actions";
import { Stars } from "./ScoreParts";

const STARS = [{ value: "", label: "Choose…" }, { value: "5", label: "★★★★★ Excellent" }, { value: "4", label: "★★★★ Good" }, { value: "3", label: "★★★ Acceptable" }, { value: "2", label: "★★ Poor" }, { value: "1", label: "★ Very poor" }];

/** Ratings given for one purchase, and the form to add yours (once). */
export function RateSupplier({ slug, target, supplier, data, tz }: { slug: string; target: { poId?: string; requestId?: string }; supplier: { id: string; name: string } | null; data: Awaited<ReturnType<typeof purchaseRatings>>; tz: string }) {
  if (!data || !supplier || (!data.canRate && data.rows.length === 0)) return null;
  return (
    <Card title="Rate this supplier" description="Ratings count towards the supplier's performance score and cannot be changed.">
      <p className="mb-3 text-[13px]"><Link className="link font-medium" href={`/o/${slug}/suppliers/${supplier.id}#scorecard`}>{supplier.name}</Link> <span className="text-ink-3">· see scorecard</span></p>
      {data.rows.length > 0 && <ul className="mb-4 space-y-3">{data.rows.map(({ r, reviewer }) => (
        <li key={r.id} className="text-[12.5px]"><div className="flex justify-between gap-2"><span className="font-medium">{reviewer}</span><span className="text-ink-3">{formatDate(r.createdAt, tz)}</span></div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-ink-2"><span>Quality <Stars value={r.quality} size={11} /></span><span>Delivery <Stars value={r.delivery} size={11} /></span><span>Service <Stars value={r.service} size={11} /></span></div>
          {r.comment && <p className="mt-1 text-ink-2">{r.comment}</p>}</li>))}</ul>}
      {data.canRate && <GenericForm idPrefix="rate" cols={1} action={rateSupplierAction.bind(null, slug, target)} submit="Save rating" fields={[
        { name: "quality", label: "Quality of goods or work", type: "select", options: STARS },
        { name: "delivery", label: "Delivery (on time, complete)", type: "select", options: STARS },
        { name: "service", label: "Service and communication", type: "select", options: STARS },
        { name: "comment", label: "Comment (optional)", type: "textarea" },
      ]} />}
    </Card>
  );
}
