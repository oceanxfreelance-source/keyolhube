import type { FieldDef } from "@/ui/GenericForm";
import { ASSET_CATEGORIES } from "@/modules/assets/service";

type Opt = { departments: { id: string; code: string; name: string }[]; suppliers: { id: string; name: string }[] };
type A = Partial<{ name: string; category: string; description: string | null; serialNo: string | null; departmentId: string | null; location: string | null; custodian: string | null; supplierId: string | null; reference: string | null;
  acquiredOn: string; cost: string; residualValue: string; depreciationMethod: string; usefulLifeMonths: number | null; warrantyUntil: string | null; condition: string }> & { requestNumber?: string | null };

export const assetFields = (o: Opt, a: A = {}): FieldDef[] => [
  { name: "name", label: "Asset name", defaultValue: a.name, placeholder: "e.g. Toyota Hilux, laptop, conference table" },
  { name: "category", label: "Category", type: "select", defaultValue: a.category ?? "", options: [{ value: "", label: "Choose…" }, ...[...new Set([...ASSET_CATEGORIES.map((c) => c.name), ...(a.category ? [a.category] : [])])].map((c) => ({ value: c, label: c }))] },
  { name: "serialNo", label: "Serial / registration number", defaultValue: a.serialNo },
  { name: "condition", label: "Condition", type: "select", defaultValue: a.condition ?? "good", options: [{ value: "new", label: "New" }, { value: "good", label: "Good" }, { value: "fair", label: "Fair" }, { value: "poor", label: "Poor" }] },
  { name: "departmentId", label: "Department", type: "select", defaultValue: a.departmentId ?? "", options: [{ value: "", label: "Not assigned" }, ...o.departments.map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` }))] },
  { name: "location", label: "Location", defaultValue: a.location, placeholder: "e.g. Main office, room 2" },
  { name: "custodian", label: "Custodian (person responsible)", defaultValue: a.custodian },
  { name: "supplierId", label: "Supplier", type: "select", defaultValue: a.supplierId ?? "", options: [{ value: "", label: "—" }, ...o.suppliers.map((s) => ({ value: s.id, label: s.name }))] },
  { name: "acquiredOn", label: "Date acquired", type: "date", defaultValue: a.acquiredOn },
  { name: "cost", label: "Cost", type: "money", defaultValue: a.cost, hint: "Purchase price including delivery and installation" },
  { name: "depreciationMethod", label: "Depreciation", type: "select", defaultValue: a.depreciationMethod ?? "straight_line", options: [{ value: "straight_line", label: "Straight line" }, { value: "none", label: "None (e.g. land)" }] },
  { name: "usefulLifeYears", label: "Useful life (years)", defaultValue: a.usefulLifeMonths ? String(+(a.usefulLifeMonths / 12).toFixed(2)) : "", placeholder: "e.g. 5", hint: "Computers 3, furniture 7, vehicles 8" },
  { name: "residualValue", label: "Residual value", type: "money", defaultValue: a.residualValue ?? "", hint: "Expected value at the end of its life (optional)" },
  { name: "warrantyUntil", label: "Warranty until", type: "date", defaultValue: a.warrantyUntil },
  { name: "requestNumber", label: "Purchase request number", defaultValue: a.requestNumber ?? "", placeholder: "e.g. PR-2026-0001 (optional)" },
  { name: "reference", label: "Other reference", defaultValue: a.reference, placeholder: "e.g. VIYA PO or invoice number" },
  { name: "description", label: "Description / notes", type: "textarea", defaultValue: a.description, full: true },
];
