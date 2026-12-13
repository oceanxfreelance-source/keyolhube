import type { FieldDef } from "@/ui/GenericForm";
type P = { code?: string; name?: string; description?: string | null; kind?: string; unit?: string; unitPrice?: string; taxRateId?: string | null; active?: boolean };
export const productFields = (rates: { id: string; name: string }[], p: P = {}): FieldDef[] => [
  { name: "code", label: "Code", defaultValue: p.code, placeholder: "e.g. INSPECT" }, { name: "name", label: "Name", defaultValue: p.name },
  { name: "kind", label: "Type", type: "select", options: [{ value: "service", label: "Service" }, { value: "product", label: "Product" }], defaultValue: p.kind ?? "service" },
  { name: "unit", label: "Unit", defaultValue: p.unit ?? "each", placeholder: "each, hour, visit, kg" },
  { name: "unitPrice", label: "Price (before tax)", type: "money", defaultValue: p.unitPrice },
  { name: "taxRateId", label: "Tax rate", type: "select", options: [{ value: "", label: "Use the default rate" }, ...rates.map((r) => ({ value: r.id, label: r.name }))], defaultValue: p.taxRateId ?? "" },
  { name: "description", label: "Description (optional, printed)", type: "textarea", defaultValue: p.description, full: true },
  ...(p.code ? [{ name: "active", label: "Active (available on new documents)", type: "checkbox", defaultChecked: p.active ?? true } as FieldDef] : []),
];
