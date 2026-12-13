import type { FieldDef } from "@/ui/GenericForm";
type S = { code?: string; name?: string; legalName?: string | null; registrationNo?: string | null; taxNo?: string | null; category?: string | null; contactPerson?: string | null; email?: string | null; phone?: string | null; address?: string | null; country?: string | null; paymentTerms?: string | null; notes?: string | null };
export const supplierFields = (s: S = {}): FieldDef[] => [
  { name: "code", label: "Code", defaultValue: s.code, placeholder: "e.g. ACME" }, { name: "name", label: "Trading name", defaultValue: s.name },
  { name: "legalName", label: "Legal name", defaultValue: s.legalName }, { name: "registrationNo", label: "Registration number", defaultValue: s.registrationNo },
  { name: "taxNo", label: "Tax / GST number", defaultValue: s.taxNo }, { name: "category", label: "Category", defaultValue: s.category, placeholder: "e.g. Construction" },
  { name: "contactPerson", label: "Contact person", defaultValue: s.contactPerson }, { name: "email", label: "Email", type: "email", defaultValue: s.email },
  { name: "phone", label: "Phone", defaultValue: s.phone }, { name: "country", label: "Country (2 letters)", defaultValue: s.country ?? "MV", maxLength: 2 },
  { name: "paymentTerms", label: "Payment terms", defaultValue: s.paymentTerms, placeholder: "e.g. 30 days" },
  { name: "address", label: "Address", type: "textarea", defaultValue: s.address, full: true }, { name: "notes", label: "Notes", type: "textarea", defaultValue: s.notes, full: true },
];
