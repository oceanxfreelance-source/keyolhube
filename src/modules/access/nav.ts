// Sidebar navigation. An item shows only if the module is built, the organisation has the feature,
// and the user has one of the permissions. Unbuilt modules are hidden, never shown as working.
import type { FeatureKey, OrgType } from "./catalog";

export type NavItem = { key: string; label: string; path: string; icon: string; features?: FeatureKey[]; permissions?: string[]; built: boolean; types?: OrgType[] };

export const NAV: NavItem[] = [
  { key: "overview", label: "Overview", path: "", icon: "LayoutDashboard", built: true },
  { key: "employees", label: "Employees", path: "/employees", icon: "Users", features: ["hr"], built: true },
  { key: "leave", label: "Leave", path: "/leave", icon: "CalendarDays", features: ["hr"], built: true },
  { key: "letters", label: "Letters", path: "/letters", icon: "FileText", features: ["hr"], built: true },
  { key: "files", label: "Personal files", path: "/files", icon: "FolderOpen", features: ["hr"], permissions: ["hr.manage", "hr.view"], built: true },
  { key: "leaving", label: "Leaving", path: "/leaving", icon: "DoorOpen", features: ["hr"], built: true },
  { key: "attendance", label: "Attendance", path: "/attendance", icon: "Clock", features: ["attendance"], built: true },
  { key: "payroll", label: "Payroll & Payslips", path: "/payroll", icon: "Wallet", features: ["payroll"], built: true },
  { key: "payrequests", label: "Pay requests", path: "/pay-requests", icon: "HandCoins", features: ["attendance", "payroll"], built: true },
  { key: "departments", label: "Departments", path: "/departments", icon: "Network", features: ["departments"], built: true },
  { key: "reports", label: "Reports", path: "/reports", icon: "BarChart3", features: ["reports"], permissions: ["reports.view"], built: true },
  { key: "documents", label: "Policies & Documents", path: "/documents", icon: "Files", features: ["documents"], built: true },
  { key: "audit", label: "Audit Log", path: "/audit", icon: "ScrollText", features: ["audit_log"], permissions: ["audit.view"], built: true },
  { key: "settings", label: "Settings", path: "/settings", icon: "Settings", permissions: ["settings.manage", "members.view", "roles.manage"], built: true },
];

export function visibleNav(ctx: { org: { type: OrgType }; features: Set<FeatureKey>; permissions: Set<string> }) {
  return NAV.filter((i) => i.built
    && (!i.types || i.types.includes(ctx.org.type))
    && (!i.features || i.features.some((f) => ctx.features.has(f)))
    && (!i.permissions || i.permissions.some((p) => ctx.permissions.has(p))));
}

/** Modules that exist in the product but are not built yet (shown on the overview roadmap, not in navigation). */
export function upcomingModules(ctx: { org: { type: OrgType }; features: Set<FeatureKey> }) {
  return NAV.filter((i) => !i.built && (!i.types || i.types.includes(ctx.org.type)) && (!i.features || i.features.some((f) => ctx.features.has(f))));
}
