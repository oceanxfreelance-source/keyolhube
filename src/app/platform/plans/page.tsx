import { editionAllows, FEATURES, type FeatureKey } from "@/modules/access/catalog";
import { listPlans } from "@/modules/platform/service";
import { Badge, Card, Notice, PageHeader } from "@/ui/core";
import { planAction } from "../actions";
import { PlanForm } from "./PlanForm";

export const metadata = { title: "Plans" };
export default async function Plans() {
  const plans = await listPlans();
  return (
    <>
      <PageHeader title="Plans and features" description="What each plan includes. Prices are not set in the software; billing is arranged separately until a payment provider is chosen." />
      <div className="mb-6"><Notice>Changes apply immediately to every organisation on the plan. Edition rules cannot be overridden: council plans never include purchase orders or invoices, business plans never include VIYA features.</Notice></div>
      <div className="space-y-6">
        {plans.map((p) => (
          <Card key={p.id} title={p.name} actions={<Badge tone="navy">{p.edition} edition</Badge>}>
            <PlanForm action={planAction.bind(null, p.id)} plan={p}
              features={(Object.keys(FEATURES) as FeatureKey[]).map((k) => ({ key: k, label: FEATURES[k], allowed: p.edition === "any" || editionAllows(p.edition === "council" ? "council" : "business", k) }))} />
          </Card>
        ))}
      </div>
    </>
  );
}
