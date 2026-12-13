import type { FieldDef } from "@/ui/GenericForm";
type I = Partial<{ code: string; name: string; category: string | null; unit: string; location: string | null; reorderLevel: string; reorderQty: string | null }>;
const q = (v: string | null | undefined) => (v == null ? "" : String(Number(v)));
export const stockItemFields = (i: I = {}): FieldDef[] => [
  { name: "code", label: "Code", defaultValue: i.code, placeholder: "e.g. CLN-BLEACH" },
  { name: "name", label: "Name", defaultValue: i.name, placeholder: "e.g. Bleach 5 L" },
  { name: "category", label: "Category", defaultValue: i.category, placeholder: "e.g. Cleaning, Stationery" },
  { name: "unit", label: "Unit", defaultValue: i.unit, placeholder: "e.g. bottle, box, ream" },
  { name: "location", label: "Store location", defaultValue: i.location, placeholder: "e.g. Main store, shelf B" },
  { name: "reorderLevel", label: "Reorder level", defaultValue: q(i.reorderLevel), hint: "Shown as low stock at or below this" },
  { name: "reorderQty", label: "Usual reorder quantity", defaultValue: q(i.reorderQty) },
];
