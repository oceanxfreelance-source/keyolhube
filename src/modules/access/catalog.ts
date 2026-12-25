// OceanX HR product catalogue: features (what an organisation's plan unlocks), edition rules (what each
// organisation type may ever have), permissions (what a role may do) and role templates.
// Dependency-free so the migration script can import it directly.

export type OrgType = "council" | "business" | "sole_trader" | "other";

export const FEATURES = {
  departments: "Departments",
  hr: "Employees, documents and leave",
  attendance: "Attendance and overtime",
  payroll: "Payroll, payslips and pension",
  reports: "HR reports",
  documents: "Policy documents",
  audit_log: "Audit log",
} as const;
export type FeatureKey = keyof typeof FEATURES;

/** Edition rules. The HR product is the same for every organisation type; these stay so a feature can be limited later. */
export const BUSINESS_ONLY: readonly FeatureKey[] = [];
export const COUNCIL_ONLY: readonly FeatureKey[] = [];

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
  { key: "hr.view", module: "Employees", description: "View every employee record", feature: "hr" },
  { key: "hr.manage", module: "Employees", description: "Add and edit employees and their documents", feature: "hr" },
  { key: "hr.salary", module: "Employees", description: "View and edit salaries, allowances and bank details", feature: "hr" },
  { key: "leave.approve", module: "Leave", description: "Approve or reject anyone's leave", feature: "hr" },
  { key: "leave.approve_team", module: "Leave", description: "Approve or reject leave for the employees they supervise", feature: "hr" },
  { key: "leave.manage", module: "Leave", description: "Manage leave types, holidays and balance adjustments", feature: "hr" },
  { key: "attendance.manage", module: "Attendance", description: "Record and correct attendance and overtime for anyone", feature: "attendance" },
  { key: "payroll.prepare", module: "Payroll", description: "Prepare monthly payroll and edit payslips", feature: "payroll" },
  { key: "payroll.approve", module: "Payroll", description: "Approve payroll and mark it paid", feature: "payroll" },
  { key: "reports.view", module: "Reports", description: "View HR reports", feature: "reports" },
  { key: "reports.export", module: "Reports", description: "Export reports", feature: "reports" },
  { key: "documents.manage", module: "Documents", description: "Upload and manage policy documents", feature: "documents" },
];
export const PERMISSION_KEYS = new Set(PERMISSIONS.map((p) => p.key));

type RoleTemplate = { key: string; name: string; description: string; permissions: string[] | "*" };
export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  { key: "owner", name: "Owner / Administrator", description: "Full control of the organisation", permissions: "*" },
  { key: "hr_manager", name: "HR Manager", description: "Employee records, leave, attendance and payroll preparation",
    permissions: ["members.view", "departments.manage", "hr.view", "hr.manage", "hr.salary", "leave.approve", "leave.approve_team", "leave.manage", "attendance.manage", "payroll.prepare", "reports.view", "reports.export", "documents.manage", "audit.view"] },
  { key: "payroll_officer", name: "Payroll Officer", description: "Prepares payroll; cannot approve their own run",
    permissions: ["hr.view", "hr.salary", "attendance.manage", "payroll.prepare", "reports.view", "reports.export"] },
  { key: "manager", name: "Manager", description: "Sees everyone, approves leave and payroll",
    permissions: ["members.view", "hr.view", "leave.approve", "leave.approve_team", "payroll.approve", "reports.view", "reports.export", "audit.view"] },
  { key: "department_head", name: "Department Head", description: "Approves leave and attendance for their direct reports",
    permissions: ["members.view", "reports.view", "leave.approve_team"] },
  { key: "supervisor", name: "Supervisor", description: "Approves leave for the employees they supervise", permissions: ["leave.approve_team"] },
  { key: "employee", name: "Employee", description: "Self-service: own record, leave, attendance and payslips", permissions: [] },
];

export type PlanSeed = { key: string; name: string; edition: "council" | "business" | "any"; maxUsers: number | null; sortOrder: number; features: FeatureKey[] };
const STARTER: FeatureKey[] = ["departments", "hr", "documents", "audit_log", "reports"];
const PROFESSIONAL: FeatureKey[] = [...STARTER, "attendance", "payroll"];
export const DEFAULT_PLANS: readonly PlanSeed[] = [
  { key: "council", name: "Council Edition", edition: "council", maxUsers: 50, sortOrder: 0, features: PROFESSIONAL },
  { key: "starter", name: "Starter", edition: "business", maxUsers: 10, sortOrder: 1, features: STARTER },
  { key: "professional", name: "Professional", edition: "business", maxUsers: 30, sortOrder: 2, features: PROFESSIONAL },
  { key: "business", name: "Business", edition: "business", maxUsers: 100, sortOrder: 3, features: PROFESSIONAL },
  { key: "enterprise", name: "Enterprise", edition: "business", maxUsers: null, sortOrder: 4, features: PROFESSIONAL },
];
/** The trial plan a new organisation starts on. "Other" organisations do not get business workflows by default. */
export const DEFAULT_PLAN_FOR: Record<OrgType, string> = { council: "council", business: "business", sole_trader: "business", other: "business" };

export const ORG_TYPE_LABEL: Record<OrgType, string> = { council: "Council", business: "Private company", sole_trader: "Sole proprietorship", other: "Other organisation" };
export const EDITION_LABEL: Record<OrgType, string> = { council: "Council Edition", business: "Business Edition", sole_trader: "Sole Proprietorship Edition", other: "Custom configuration" };
