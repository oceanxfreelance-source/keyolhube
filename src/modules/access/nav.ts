// Sidebar navigation. An item shows only if the module is built, the organisation has the feature,
// and the user has one of the permissions. Unbuilt modules are hidden, never shown as working.
import type { FeatureKey, OrgType } from "./catalog";

export type NavItem = { key: string; label: string; path: string; icon: string; features?: FeatureKey[]; permissions?: string[]; built: boolean; types?: OrgType[] };

export const NAV: NavItem[] = [
  { key: "overview", label: "Overview", path: "", icon: "LayoutDashboard", built: true },
  { key: "requests", label: "Purchase Requests", path: "/requests", icon: "FileText", features: ["purchase_requests"], built: true },
  { key: "approvals", label: "My Approvals", path: "/approvals", icon: "CheckSquare", features: ["approvals"], permissions: ["approvals.act"], built: true },
  { key: "procurement", label: "Procurement", path: "/procurement", icon: "Workflow", features: ["rfq", "council_procurement_tracking"], permissions: ["procurement.process"], built: true },
  { key: "suppliers", label: "Suppliers", path: "/suppliers", icon: "Building2", features: ["suppliers"], permissions: ["suppliers.view"], built: true },
  { key: "purchase-orders", label: "Purchase Orders", path: "/purchase-orders", icon: "ClipboardList", features: ["purchase_orders"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "receiving", label: "Goods Receiving", path: "/receiving", icon: "PackageCheck", features: ["receiving"], permissions: ["receiving.record", "po.manage"], built: true },
  { key: "assets", label: "Asset Inventory", path: "/assets", icon: "Armchair", features: ["fixed_assets"], permissions: ["assets.view"], built: true },
  { key: "stock", label: "Stock", path: "/stock", icon: "Boxes", features: ["stock"], permissions: ["stock.view"], built: true },
  { key: "invoices", label: "Supplier Invoices", path: "/invoices", icon: "Receipt", features: ["invoices"], permissions: ["invoices.manage", "invoices.verify", "payments.record"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "payments", label: "Payments", path: "/payments", icon: "Wallet", features: ["payments"], permissions: ["payments.record", "invoices.verify"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "sales", label: "Sales & Invoicing", path: "/sales", icon: "BadgeDollarSign", features: ["sales"], permissions: ["sales.view"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "customers", label: "Customers", path: "/customers", icon: "Users", features: ["sales"], permissions: ["sales.view"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "products", label: "Products & Services", path: "/products", icon: "Tags", features: ["sales"], permissions: ["sales.view"], built: true, types: ["business", "sole_trader", "other"] },
  { key: "budgets", label: "Budgets", path: "/budgets", icon: "PiggyBank", features: ["budgets"], permissions: ["budgets.view"], built: true },
  { key: "activity-codes", label: "Activity Codes", path: "/activity-codes", icon: "Hash", features: ["activity_codes"], built: true },
  { key: "departments", label: "Departments", path: "/departments", icon: "Network", features: ["departments"], built: true },
  { key: "projects", label: "Projects", path: "/projects", icon: "FolderKanban", features: ["projects"], built: true },
  { key: "reports", label: "Reports & Analytics", path: "/reports", icon: "BarChart3", features: ["reports"], permissions: ["reports.view", "reports.finance"], built: true },
  { key: "documents", label: "Documents", path: "/documents", icon: "Files", features: ["documents"], built: true },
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
