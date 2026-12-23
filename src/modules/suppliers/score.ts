// Supplier performance score. Pure: takes counts, returns rates, a 0-100 score and a grade.
// Each measure only counts when there is data for it; the weights of the measures that have data
// are rescaled to 100, so a council (no purchase orders) is scored on what it does record.

export type MetricKey = "onTime" | "quality" | "invoices" | "price" | "response" | "ratings";

export const METRICS: { key: MetricKey; label: string; weight: number; help: string }[] = [
  { key: "onTime", label: "On-time delivery", weight: 30, help: "Purchase orders fully delivered by their delivery date" },
  { key: "quality", label: "Delivery quality", weight: 25, help: "Delivered lines with nothing rejected" },
  { key: "invoices", label: "Invoice accuracy", weight: 15, help: "Invoices that matched the order and delivery first time" },
  { key: "price", label: "Price competitiveness", weight: 15, help: "Lowest compliant quote divided by this supplier's quote, averaged" },
  { key: "response", label: "Quote response", weight: 5, help: "Quotation requests this supplier answered" },
  { key: "ratings", label: "Staff ratings", weight: 10, help: "Average of quality, delivery and service ratings (1 to 5 stars)" },
];

/** Minimum number of recorded events (deliveries, invoices, quotes, ratings...) before an overall score is shown. */
export const MIN_EVENTS = 3;

export type RawMetrics = {
  poDue: number; poOnTime: number;
  linesReceived: number; linesClean: number;
  invoices: number; invoicesMatched: number;
  priceSamples: number; priceIndexSum: number;
  invited: number; responded: number;
  ratings: number; ratingAvg: number | null; // 1..5
};

export type Measure = { key: MetricKey; label: string; weight: number; rate: number | null; sample: number };
export type Score = { measures: Measure[]; score: number | null; grade: Grade | null; events: number };
export type Grade = "A" | "B" | "C" | "D";

export const emptyMetrics = (): RawMetrics => ({ poDue: 0, poOnTime: 0, linesReceived: 0, linesClean: 0, invoices: 0, invoicesMatched: 0, priceSamples: 0, priceIndexSum: 0, invited: 0, responded: 0, ratings: 0, ratingAvg: null });

export function gradeFor(score: number): Grade {
  return score >= 85 ? "A" : score >= 70 ? "B" : score >= 55 ? "C" : "D";
}

export function scoreSupplier(m: RawMetrics): Score {
  const ratio = (n: number, d: number) => (d > 0 ? Math.min(1, Math.max(0, n / d)) : null);
  const rates: Record<MetricKey, [number | null, number]> = {
    onTime: [ratio(m.poOnTime, m.poDue), m.poDue],
    quality: [ratio(m.linesClean, m.linesReceived), m.linesReceived],
    invoices: [ratio(m.invoicesMatched, m.invoices), m.invoices],
    price: [ratio(m.priceIndexSum, m.priceSamples), m.priceSamples],
    response: [ratio(m.responded, m.invited), m.invited],
    ratings: [m.ratings > 0 && m.ratingAvg != null ? Math.min(1, Math.max(0, (m.ratingAvg - 1) / 4)) : null, m.ratings],
  };
  const measures = METRICS.map((d) => ({ key: d.key, label: d.label, weight: d.weight, rate: rates[d.key][0], sample: rates[d.key][1] }));
  const withData = measures.filter((x) => x.rate != null);
  const events = m.poDue + m.linesReceived + m.invoices + m.priceSamples + m.invited + m.ratings;
  const totalWeight = withData.reduce((a, x) => a + x.weight, 0);
  if (events < MIN_EVENTS || totalWeight === 0) return { measures, score: null, grade: null, events };
  const score = Math.round((withData.reduce((a, x) => a + x.weight * (x.rate as number), 0) / totalWeight) * 100);
  return { measures, score, grade: gradeFor(score), events };
}
