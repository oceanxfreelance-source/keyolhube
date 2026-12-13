import type { FieldDef } from "@/ui/GenericForm";
type C = { code?: string; name?: string; legalName?: string | null; tin?: string | null; contactPerson?: string | null; email?: string | null; phone?: string | null; address?: string | null; paymentTermsDays?: number; creditLimit?: string | null; notes?: string | null };
export const customerFields = (c: C = {}): FieldDef[] => [
  { name: "code", label: "Code", defaultValue: c.code, placeholder: "e.g. SUNSET" }, { name: "name", label: "Name", defaultValue: c.name },
  { name: "legalName", label: "Legal name", defaultValue: c.legalName }, { name: "tin", label: "TIN", defaultValue: c.tin, hint: "Printed on tax invoices" },
  { name: "contactPerson", label: "Contact person", defaultValue: c.contactPerson }, { name: "email", label: "Email", type: "email", defaultValue: c.email },
  { name: "phone", label: "Phone", defaultValue: c.phone }, { name: "paymentTermsDays", label: "Payment terms (days)", type: "number", defaultValue: String(c.paymentTermsDays ?? 30) },
  { name: "creditLimit", label: "Credit limit", type: "money", defaultValue: c.creditLimit ?? "", hint: "Optional" },
  { name: "address", label: "Address", type: "textarea", defaultValue: c.address, full: true }, { name: "notes", label: "Notes", type: "textarea", defaultValue: c.notes, full: true },
];
