// The product catalogue: features (what an organisation's plan unlocks), edition rules (what each
// organisation type may ever have), permissions (what a role may do) and role templates.
// Dependency-free so the migration script can import it directly.

export type OrgType = "council" | "business" | "sole_trader" | "other";

export const FEATURES = {
  // Shared modules
  budgets: "Budgets",
  activity_codes: "Activity codes",
  departments: "Departments",
  projects: "Projects",
  purchase_requests: "Purchase requests",
  approvals: "Approvals",
  advanced_workflows: "Advanced approval workflows",
  suppliers: "Suppliers",
  rfq: "Requests for quotation",
  quotations: "Quotation comparison",
  receiving: "Goods receiving",
  reports: "Reports",
  advanced_reports: "Advanced analytics",
  documents: "Documents",
  audit_log: "Audit log",
  fixed_assets: "Fixed asset register",
  stock: "Stock (consumables)",
  hr: "HR: employees and leave",
  // Business Edition only
  purchase_orders: "Purchase orders",
  invoices: "Supplier invoices",
  three_way_match: "Three-way matching",
  payments: "Payment tracking",
  // Council Edition only (VIYA companion)
  viya_references: "VIYA reference numbers",
  council_procurement_tracking: "Internal procurement tracking",
  council_finance_tracking: "Internal finance tracking",
} as const;
export type FeatureKey = keyof typeof FEATURES;

/** Features that only private companies (and opted-in "other" organisations) may ever have. */
export const BUSINESS_ONLY: readonly FeatureKey[] = ["purchase_orders", "invoices", "three_way_match", "payments"];
/** Features that only councils may ever have. VIYA is never shown to anyone else. */
export const COUNCIL_ONLY: readonly FeatureKey[] = ["viya_references", "council_procurement_tracking", "council_finance_tracking"];

/** Whether an organisation of this type may ever have this feature, regardless of plan or override. */
export function editionAllows(type: OrgType, feature: FeatureKey): boolean {
  if (COUNCIL_ONLY.includes(feature)) return type === "council";
  if (BUSINESS_ONLY.includes(feature)) return type !== "council";
  return true;
}

/** Effective features = plan features + platform overrides, always filtered by the edition rules. */
export function effectiveFeatures(type: OrgType, planFeatures: Iterable<string>, overrides: { feature: string; enabled: boolean }[] = []): Set<FeatureKey> {
  const set = new Set<string>(planFeatures);
  for (const o of overrides) {
    if (o.enabled) set.add(o.feature);
    else set.delete(o.feature);
  }
  const out = new Set<FeatureKey>();
  for (const f of set) if (f in FEATURES && editionAllows(type, f as FeatureKey)) out.add(f as FeatureKey);
  return out;
}

export type Permission = { key: string; module: string; description: string; feature?: FeatureKey };
export const PERMISSIONS: readonly Permission[] = [
  { key: "settings.manage", module: "Administration", description: "Change organisation settings and profile" },
  { key: "members.view", module: "Administration", description: "See the list of members" },
  { key: "members.manage", module: "Administration", description: "Invite, suspend and change members' roles" },
  { key: "roles.manage", module: "Administration", description: "Create and edit roles and their permissions" },
  { key: "departments.manage", module: "Administration", description: "Create and edit departments", feature: "departments" },
  { key: "audit.view", module: "Administration", description: "View the audit log", feature: "audit_log" },
  { key: "audit.export", module: "Administration", description: "Export the audit log", feature: "audit_log" },
  { key: "budgets.view", module: "Budgets", description: "View budgets and balances", feature: "budgets" },
  { key: "budgets.manage", module: "Budgets", description: "Create and edit budgets, revisions and transfers", feature: "budgets" },
  { key: "budgets.approve", module: "Budgets", description: "Approve budgets, revisions and transfers", feature: "budgets" },
  { key: "activity_codes.manage", module: "Budgets", description: "Create and edit activity codes", feature: "activity_codes" },
  { key: "projects.manage", module: "Budgets", description: "Create and edit projects", feature: "projects" },
  { key: "requests.create", module: "Purchase requests", description: "Create and submit purchase requests", feature: "purchase_requests" },
  { key: "requests.view_department", module: "Purchase requests", description: "View requests from own department", feature: "purchase_requests" },
  { key: "requests.view_all", module: "Purchase requests", description: "View all purchase requests", feature: "purchase_requests" },
  { key: "approvals.act", module: "Approvals", description: "Approve, reject or request changes when assigned", feature: "approvals" },
  { key: "approval_workflows.manage", module: "Approvals", description: "Configure approval workflows", feature: "approvals" },
  { key: "suppliers.view", module: "Procurement", description: "View suppliers", feature: "suppliers" },
  { key: "suppliers.manage", module: "Procurement", description: "Create and edit suppliers", feature: "suppliers" },
  { key: "suppliers.bank_details", module: "Procurement", description: "View and edit supplier bank details", feature: "suppliers" },
  { key: "hr.view", module: "HR", description: "View employee records", feature: "hr" },
  { key: "hr.manage", module: "HR", description: "Add and edit employees and their documents", feature: "hr" },
  { key: "hr.salary", module: "HR", description: "View and edit salaries and bank details", feature: "hr" },
  { key: "leave.approve", module: "HR", description: "Approve or reject leave for anyone", feature: "hr" },
  { key: "leave.manage", module: "HR", description: "Manage leave types, holidays and balance adjustments", feature: "hr" },
  { key: "suppliers.review", module: "Procurement", description: "Rate suppliers after a purchase", feature: "suppliers" },
  { key: "procurement.process", module: "Procurement", description: "Process approved requests, RFQs and quotations", feature: "rfq" },
  { key: "quotations.decide", module: "Procurement", description: "Record the supplier selection decision", feature: "quotations" },
  { key: "council.references", module: "Procurement", description: "Record VIYA reference numbers and internal status", feature: "viya_references" },
  { key: "po.manage", module: "Purchase orders", description: "Create and edit purchase orders", feature: "purchase_orders" },
  { key: "po.approve", module: "Purchase orders", description: "Approve purchase orders", feature: "purchase_orders" },
  { key: "po.issue", module: "Purchase orders", description: "Issue purchase orders to suppliers", feature: "purchase_orders" },
  { key: "receiving.record", module: "Receiving", description: "Record goods received", feature: "receiving" },
  { key: "invoices.manage", module: "Finance", description: "Enter supplier invoices", feature: "invoices" },
  { key: "invoices.verify", module: "Finance", description: "Verify and approve supplier invoices", feature: "invoices" },
  { key: "payments.record", module: "Finance", description: "Record payments", feature: "payments" },
  { key: "council.finance", module: "Finance", description: "Update internal finance status (council)", feature: "council_finance_tracking" },
  { key: "reports.view", module: "Reports", description: "View reports and dashboards", feature: "reports" },
  { key: "reports.finance", module: "Reports", description: "View financial reports", feature: "reports" },
  { key: "reports.export", module: "Reports", description: "Export reports", feature: "reports" },
  { key: "assets.view", module: "Inventory", description: "View the fixed asset register", feature: "fixed_assets" },
  { key: "assets.manage", module: "Inventory", description: "Register, edit and move fixed assets", feature: "fixed_assets" },
  { key: "assets.dispose", module: "Inventory", description: "Record the disposal of fixed assets", feature: "fixed_assets" },
  { key: "stock.view", module: "Inventory", description: "View stock items and levels", feature: "stock" },
  { key: "stock.manage", module: "Inventory", description: "Create stock items, receive and adjust stock", feature: "stock" },
  { key: "stock.issue", module: "Inventory", description: "Issue stock to departments and staff", feature: "stock" },
  { key: "documents.manage", module: "Documents", description: "Upload and manage documents", feature: "documents" },
];
export const PERMISSION_KEYS = new Set(PERMISSIONS.map((p) => p.key));

type RoleTemplate = { key: string; name: string; description: string; permissions: string[] | "*" };
export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  { key: "owner", name: "Owner / Administrator", description: "Full control of the organisation", permissions: "*" },
  { key: "manager", name: "Manager", description: "Organisation-wide visibility, reports and approvals when assigned",
    permissions: ["hr.view", "leave.approve", "suppliers.review", "members.view", "audit.view", "budgets.view", "requests.create", "requests.view_all", "approvals.act", "suppliers.view", "po.approve", "quotations.decide", "invoices.verify", "reports.view", "reports.finance", "reports.export", "assets.view", "stock.view"] },
  { key: "department_head", name: "Department Head", description: "Department requests, approvals and budgets",
    permissions: ["suppliers.review", "members.view", "budgets.view", "requests.create", "requests.view_department", "approvals.act", "reports.view", "assets.view", "stock.view"] },
  { key: "approver", name: "Approver", description: "Reviews and decides on assigned approvals",
    permissions: ["budgets.view", "requests.create", "approvals.act"] },
  { key: "procurement_officer", name: "Procurement Officer", description: "Suppliers, quotations and procurement processing",
    permissions: ["suppliers.review", "budgets.view", "requests.create", "requests.view_all", "suppliers.view", "suppliers.manage", "procurement.process", "council.references", "po.manage", "receiving.record", "documents.manage", "reports.view", "assets.view", "assets.manage", "stock.view", "stock.manage", "stock.issue"] },
  { key: "finance_officer", name: "Finance Officer", description: "Invoices, payments and financial reports",
    permissions: ["suppliers.review", "budgets.view", "requests.create", "requests.view_all", "suppliers.view", "suppliers.bank_details", "invoices.manage", "invoices.verify", "payments.record", "council.finance", "council.references", "reports.view", "reports.finance", "reports.export", "assets.view", "assets.manage", "assets.dispose", "stock.view"] },
  { key: "receiving_officer", name: "Receiving Officer", description: "Records deliveries",
    permissions: ["suppliers.review", "requests.create", "receiving.record", "documents.manage", "stock.view", "stock.manage", "stock.issue"] },
  { key: "hr_manager", name: "HR Manager", description: "Employee records, leave and payroll", permissions: ["hr.view", "hr.manage", "hr.salary", "leave.approve", "leave.manage", "members.view"] },
  { key: "employee", name: "Employee", description: "Creates and tracks own purchase requests", permissions: ["requests.create"] },
];

export type PlanSeed = { key: string; name: string; edition: "council" | "business" | "any"; maxUsers: number | null; sortOrder: number; features: FeatureKey[] };
const STARTER: FeatureKey[] = ["purchase_requests", "approvals", "budgets", "activity_codes", "departments", "documents", "audit_log", "hr"];
const PROFESSIONAL: FeatureKey[] = [...STARTER, "projects", "advanced_workflows", "suppliers", "rfq", "quotations", "reports", "fixed_assets", "stock"];
const BUSINESS: FeatureKey[] = [...PROFESSIONAL, "purchase_orders", "receiving", "invoices", "three_way_match", "payments", "advanced_reports"];
export const DEFAULT_PLANS: readonly PlanSeed[] = [
  { key: "council", name: "Council Edition", edition: "council", maxUsers: 50, sortOrder: 0,
    features: [...PROFESSIONAL, "receiving", "advanced_reports", "viya_references", "council_procurement_tracking", "council_finance_tracking"] },
  { key: "starter", name: "Starter", edition: "business", maxUsers: 10, sortOrder: 1, features: STARTER },
  { key: "professional", name: "Professional", edition: "business", maxUsers: 30, sortOrder: 2, features: PROFESSIONAL },
  { key: "business", name: "Business", edition: "business", maxUsers: 100, sortOrder: 3, features: BUSINESS },
  { key: "enterprise", name: "Enterprise", edition: "business", maxUsers: null, sortOrder: 4, features: BUSINESS },
];
/** The trial plan a new organisation starts on. "Other" organisations do not get business workflows by default. */
export const DEFAULT_PLAN_FOR: Record<OrgType, string> = { council: "council", business: "business", sole_trader: "business", other: "professional" };

export const ORG_TYPE_LABEL: Record<OrgType, string> = { council: "Council", business: "Private company", sole_trader: "Sole proprietorship", other: "Other organisation" };
export const EDITION_LABEL: Record<OrgType, string> = { council: "Council Edition", business: "Business Edition", sole_trader: "Sole Proprietorship Edition", other: "Custom configuration" };
