// Typed mirror of the SQL migrations in /drizzle (the SQL files are the source of truth;
// keep this file in step with them). Used for typed queries and by Better Auth.
import { sql } from "drizzle-orm";
import { bigint, bigserial, boolean, char, customType, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid, date } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  status: text("status").notNull().default("active"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  token: text("token").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const rateLimits = pgTable("rate_limits", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const platformStaff = pgTable("platform_staff", {
  userId: text("user_id").primaryKey(),
  role: text("role").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const permissions = pgTable("permissions", {
  key: text("key").primaryKey(),
  module: text("module").notNull(),
  description: text("description").notNull(),
});
export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  edition: text("edition").notNull(),
  maxUsers: integer("max_users"),
  maxStorageMb: integer("max_storage_mb"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const planFeatures = pgTable("plan_features", {
  planId: uuid("plan_id").notNull(),
  featureKey: text("feature_key").notNull(),
}, (t) => [primaryKey({ columns: [t.planId, t.featureKey] })]);

export const organisations = pgTable("organisations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  type: text("type").$type<"council" | "business" | "sole_trader" | "other">().notNull(),
  status: text("status").$type<"active" | "suspended">().notNull().default("active"),
  isDemo: boolean("is_demo").notNull().default(false),
  baseCurrency: char("base_currency", { length: 3 }).notNull(),
  timeZone: text("time_zone").notNull(),
  country: char("country", { length: 2 }).notNull(),
  registrationNo: text("registration_no"),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  logoFileId: uuid("logo_file_id"),
  createdBy: text("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const organisationSettings = pgTable("organisation_settings", {
  orgId: uuid("org_id").primaryKey(),
  financialYearStartMonth: smallint("financial_year_start_month").notNull(),
  financialYearStartDay: smallint("financial_year_start_day").notNull(),
  allowSelfApproval: boolean("allow_self_approval").notNull(),
  approvalsRequired: boolean("approvals_required").notNull().default(true),
  budgetControlDefault: text("budget_control_default").$type<"warn" | "block">().notNull(),
  expenditureRecognition: text("expenditure_recognition").$type<"invoice_approval" | "payment">().notNull(),
  requestNumberFormat: text("request_number_format").notNull(),
  dateFormat: text("date_format").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const departments = pgTable("departments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  parentId: uuid("parent_id"),
  headMemberId: uuid("head_member_id"),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const organisationMembers = pgTable("organisation_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  userId: text("user_id").notNull(),
  status: text("status").$type<"active" | "suspended">().notNull().default("active"),
  departmentId: uuid("department_id"),
  jobTitle: text("job_title"),
  invitedBy: text("invited_by"),
  joinedAt: ts("joined_at").notNull().defaultNow(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const rolePermissions = pgTable("role_permissions", {
  orgId: uuid("org_id").notNull(),
  roleId: uuid("role_id").notNull(),
  permissionKey: text("permission_key").notNull(),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })]);
export const memberRoles = pgTable("member_roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  memberId: uuid("member_id").notNull(),
  roleId: uuid("role_id").notNull(),
  scopeDepartmentId: uuid("scope_department_id"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  email: text("email").notNull(),
  roleIds: uuid("role_ids").array().notNull(),
  departmentId: uuid("department_id"),
  tokenHash: text("token_hash").notNull(),
  invitedBy: text("invited_by").notNull(),
  expiresAt: ts("expires_at").notNull(),
  acceptedAt: ts("accepted_at"),
  acceptedBy: text("accepted_by"),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  planId: uuid("plan_id").notNull(),
  status: text("status").$type<"trial" | "active" | "past_due" | "cancelled">().notNull(),
  currentPeriodStart: date("current_period_start"),
  currentPeriodEnd: date("current_period_end"),
  notes: text("notes"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const orgFeatureOverrides = pgTable("org_feature_overrides", {
  orgId: uuid("org_id").notNull(),
  featureKey: text("feature_key").notNull(),
  enabled: boolean("enabled").notNull(),
  reason: text("reason").notNull(),
  setBy: text("set_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.orgId, t.featureKey] })]);
export const supportAccessGrants = pgTable("support_access_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  staffUserId: text("staff_user_id").notNull(),
  reason: text("reason").notNull(),
  grantedBy: text("granted_by").notNull(),
  startsAt: ts("starts_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  storageKey: text("storage_key").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  deletedAt: ts("deleted_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const fileBlobs = pgTable("file_blobs", {
  storageKey: text("storage_key").primaryKey(),
  orgId: uuid("org_id").notNull(),
  content: bytea("content").notNull(),
});
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  userId: text("user_id").notNull(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  readAt: ts("read_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const auditLogs = pgTable("audit_logs", {
  seq: bigserial("seq", { mode: "number" }).primaryKey(),
  id: uuid("id").notNull().defaultRandom(),
  orgId: uuid("org_id"),
  actorUserId: text("actor_user_id"),
  actorKind: text("actor_kind").$type<"member" | "platform_staff" | "system">().notNull(),
  action: text("action").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  comment: text("comment"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  at: ts("at").notNull().defaultNow(),
  prevHash: text("prev_hash"),
  hash: text("hash").notNull(),
});

// ---------------- Phase 2: budgets ----------------
import { numeric as _numeric } from "drizzle-orm/pg-core";
/** Money and quantities are exact decimals, read and written as strings (never JavaScript floats). */
const money = (name: string) => _numeric(name, { precision: 18, scale: 2 });

export const financialYears = pgTable("financial_years", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  label: text("label").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: text("status").$type<"planning" | "open" | "closed">().notNull().default("planning"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const budgetCategories = pgTable("budget_categories", {
  id: uuid("id").primaryKey().defaultRandom(), orgId: uuid("org_id").notNull(), code: text("code").notNull(), name: text("name").notNull(),
});
export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  departmentId: uuid("department_id"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  status: text("status").$type<"active" | "on_hold" | "completed" | "cancelled">().notNull().default("active"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const costCentres = pgTable("cost_centres", {
  id: uuid("id").primaryKey().defaultRandom(), orgId: uuid("org_id").notNull(), code: text("code").notNull(), name: text("name").notNull(),
  departmentId: uuid("department_id"), active: boolean("active").notNull().default(true),
});
export const activityCodes = pgTable("activity_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  parentId: uuid("parent_id"),
  departmentId: uuid("department_id"),
  categoryId: uuid("category_id"),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const budgetLines = pgTable("budget_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  financialYearId: uuid("financial_year_id").notNull(),
  activityCodeId: uuid("activity_code_id").notNull(),
  departmentId: uuid("department_id"),
  projectId: uuid("project_id"),
  costCentreId: uuid("cost_centre_id"),
  ownerMemberId: uuid("owner_member_id"),
  currency: char("currency", { length: 3 }).notNull(),
  originalAmount: money("original_amount").notNull(),
  controlMode: text("control_mode").$type<"warn" | "block">().notNull().default("warn"),
  status: text("status").$type<"open" | "frozen" | "closed">().notNull().default("open"),
  notes: text("notes"),
  createdBy: text("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const budgetAdjustments = pgTable("budget_adjustments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  budgetLineId: uuid("budget_line_id").notNull(),
  kind: text("kind").$type<"revision" | "supplementary">().notNull(),
  amount: money("amount").notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  requestedBy: text("requested_by").notNull(),
  decidedBy: text("decided_by"),
  decidedAt: ts("decided_at"),
  decisionComment: text("decision_comment"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const budgetTransfers = pgTable("budget_transfers", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  fromLineId: uuid("from_line_id").notNull(),
  toLineId: uuid("to_line_id").notNull(),
  amount: money("amount").notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  requestedBy: text("requested_by").notNull(),
  decidedBy: text("decided_by"),
  decidedAt: ts("decided_at"),
  decisionComment: text("decision_comment"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export type LedgerType = "allocation" | "revision" | "supplementary" | "transfer_in" | "transfer_out" | "commitment" | "commitment_release" | "expenditure" | "payment";
export const budgetLedger = pgTable("budget_ledger", {
  seq: bigserial("seq", { mode: "number" }).primaryKey(),
  orgId: uuid("org_id").notNull(),
  budgetLineId: uuid("budget_line_id").notNull(),
  entryType: text("entry_type").$type<LedgerType>().notNull(),
  amount: money("amount").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id"),
  memo: text("memo"),
  createdBy: text("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const budgetLineBalances = pgTable("budget_line_balances", {
  budgetLineId: uuid("budget_line_id").notNull(),
  orgId: uuid("org_id").notNull(),
  allocation: money("allocation").notNull(),
  commitment: money("commitment").notNull(),
  expenditure: money("expenditure").notNull(),
  paid: money("paid").notNull(),
});

// ---------------- Phase 3: purchase requests and approvals ----------------
const qty = (name: string) => _numeric(name, { precision: 18, scale: 3 });
export type RequestStatus = "draft" | "submitted" | "under_review" | "awaiting_approval" | "changes_requested" | "approved" | "rejected" | "sent_to_procurement" | "in_procurement" | "completed" | "cancelled";
export const purchaseRequests = pgTable("purchase_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  departmentId: uuid("department_id"),
  requesterMemberId: uuid("requester_member_id").notNull(),
  requestedBy: text("requested_by").notNull(),
  activityCodeId: uuid("activity_code_id"),
  budgetLineId: uuid("budget_line_id"),
  projectId: uuid("project_id"),
  category: text("category"),
  priority: text("priority").$type<"low" | "normal" | "high" | "urgent">().notNull().default("normal"),
  requiredDate: date("required_date"),
  justification: text("justification"),
  notes: text("notes"),
  currency: char("currency", { length: 3 }).notNull(),
  estimatedTotal: money("estimated_total").notNull(),
  status: text("status").$type<RequestStatus>().notNull().default("draft"),
  budgetException: boolean("budget_exception").notNull().default(false),
  workflowId: uuid("workflow_id"),
  submittedAt: ts("submitted_at"),
  approvedAt: ts("approved_at"),
  committedAmount: money("committed_amount").notNull(),
  councilStage: text("council_stage").$type<CouncilStage>(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const purchaseRequestItems = pgTable("purchase_request_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  quantity: qty("quantity").notNull(),
  unit: text("unit").notNull(),
  unitPrice: money("unit_price").notNull(),
  total: money("total").generatedAlwaysAs(sql`round(quantity * unit_price, 2)`),
});
export const requestEvents = pgTable("request_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  action: text("action").notNull(),
  actorUserId: text("actor_user_id"),
  comment: text("comment"),
  at: ts("at").notNull().defaultNow(),
});
export type WorkflowConditions = { minAmount?: string | null; maxAmount?: string | null; departmentIds?: string[]; activityCodeIds?: string[]; projectIds?: string[]; categories?: string[]; priorities?: string[]; budgetExceptionOnly?: boolean };
export type StepAssignee = { type: "members"; memberIds: string[] } | { type: "role"; roleId: string } | { type: "department_head" } | { type: "budget_owner" };
export const approvalWorkflows = pgTable("approval_workflows", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  priority: integer("priority").notNull().default(100),
  active: boolean("active").notNull().default(true),
  conditions: jsonb("conditions").$type<WorkflowConditions>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const approvalSteps = pgTable("approval_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  workflowId: uuid("workflow_id").notNull(),
  stepNo: integer("step_no").notNull(),
  name: text("name").notNull(),
  mode: text("mode").$type<"any" | "all">().notNull(),
  assignee: jsonb("assignee").$type<StepAssignee>().notNull(),
  escalateAfterHours: integer("escalate_after_hours"),
});
export const approvalDelegations = pgTable("approval_delegations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  fromMemberId: uuid("from_member_id").notNull(),
  toMemberId: uuid("to_member_id").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  reason: text("reason"),
  createdBy: text("created_by").notNull(),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const approvalTasks = pgTable("approval_tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  round: integer("round").notNull().default(1),
  stepNo: integer("step_no").notNull(),
  stepName: text("step_name").notNull(),
  mode: text("mode").$type<"any" | "all">().notNull(),
  memberId: uuid("member_id").notNull(),
  viaDelegationFrom: uuid("via_delegation_from"),
  status: text("status").$type<"pending" | "approved" | "rejected" | "changes_requested" | "superseded">().notNull().default("pending"),
  comment: text("comment"),
  decidedAt: ts("decided_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------- Phase 4: procurement
export type CouncilStage = "collecting_quotations" | "quotation_selected" | "sent_to_viya" | "viya_po_issued" | "goods_received" | "sent_for_payment" | "paid_in_viya";
export const suppliers = pgTable("suppliers", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  registrationNo: text("registration_no"),
  taxNo: text("tax_no"),
  category: text("category"),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  country: char("country", { length: 2 }),
  paymentTerms: text("payment_terms"),
  status: text("status").$type<"active" | "inactive" | "blocked">().notNull().default("active"),
  statusReason: text("status_reason"),
  notes: text("notes"),
  bankDetailsEnc: text("bank_details_enc"),
  bankAccountHint: text("bank_account_hint"),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const attachments = pgTable("attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  fileId: uuid("file_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: uuid("subject_id").notNull(),
  kind: text("kind").notNull().default("other"),
  label: text("label"),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const supplierReviews = pgTable("supplier_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  supplierId: uuid("supplier_id").notNull(),
  poId: uuid("po_id"),
  requestId: uuid("request_id"),
  quality: smallint("quality").notNull(),
  delivery: smallint("delivery").notNull(),
  service: smallint("service").notNull(),
  comment: text("comment"),
  reviewedBy: text("reviewed_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const rfqs = pgTable("rfqs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  requestId: uuid("request_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  dueDate: date("due_date"),
  status: text("status").$type<"open" | "evaluating" | "awarded" | "cancelled">().notNull().default("open"),
  selectedQuotationId: uuid("selected_quotation_id"),
  decisionReason: text("decision_reason"),
  decisionNotLowest: boolean("decision_not_lowest"),
  decidedBy: text("decided_by"),
  decidedAt: ts("decided_at"),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const rfqSuppliers = pgTable("rfq_suppliers", {
  orgId: uuid("org_id").notNull(),
  rfqId: uuid("rfq_id").notNull(),
  supplierId: uuid("supplier_id").notNull(),
  invitedAt: ts("invited_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.rfqId, t.supplierId] })]);
export const quotations = pgTable("quotations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  rfqId: uuid("rfq_id").notNull(),
  supplierId: uuid("supplier_id").notNull(),
  reference: text("reference"),
  quoteDate: date("quote_date").notNull(),
  validUntil: date("valid_until"),
  currency: char("currency", { length: 3 }).notNull(),
  deliveryDays: integer("delivery_days"),
  paymentTerms: text("payment_terms"),
  warranty: text("warranty"),
  notes: text("notes"),
  taxAmount: money("tax_amount").notNull(),
  subtotal: money("subtotal").notNull(),
  total: money("total").generatedAlwaysAs(sql`subtotal + tax_amount`),
  meetsRequirements: boolean("meets_requirements").notNull().default(true),
  status: text("status").$type<"received" | "selected" | "not_selected" | "withdrawn">().notNull().default("received"),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const quotationItems = pgTable("quotation_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  quotationId: uuid("quotation_id").notNull(),
  lineNo: integer("line_no").notNull(),
  requestItemId: uuid("request_item_id"),
  description: text("description").notNull(),
  quantity: qty("quantity").notNull(),
  unit: text("unit").notNull().default("each"),
  unitPrice: money("unit_price").notNull(),
  total: money("total").generatedAlwaysAs(sql`round(quantity * unit_price, 2)`),
});
export type OfficialRefType = "viya_pr" | "viya_po" | "viya_grn" | "viya_pv" | "viya_payment" | "other";
export const officialReferences = pgTable("official_references", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  refType: text("ref_type").$type<OfficialRefType>().notNull(),
  refNo: text("ref_no").notNull(),
  refDate: date("ref_date"),
  amount: money("amount"),
  notes: text("notes"),
  recordedBy: text("recorded_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const councilStageEvents = pgTable("council_stage_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  stage: text("stage").notNull(),
  note: text("note"),
  actorUserId: text("actor_user_id").notNull(),
  at: ts("at").notNull().defaultNow(),
});

// ---------------------------------------------------------------- Phase 5: purchase orders and receiving
export type PoStatus = "draft" | "pending_approval" | "approved" | "issued" | "partially_received" | "received" | "closed" | "cancelled";
export const purchaseOrders = pgTable("purchase_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  requestId: uuid("request_id").notNull(),
  rfqId: uuid("rfq_id"),
  quotationId: uuid("quotation_id"),
  supplierId: uuid("supplier_id").notNull(),
  status: text("status").$type<PoStatus>().notNull().default("draft"),
  currency: char("currency", { length: 3 }).notNull(),
  subtotal: money("subtotal").notNull(),
  taxAmount: money("tax_amount").notNull(),
  total: money("total").generatedAlwaysAs(sql`subtotal + tax_amount`),
  deliveryDate: date("delivery_date"),
  deliveryAddress: text("delivery_address"),
  paymentTerms: text("payment_terms"),
  terms: text("terms"),
  notes: text("notes"),
  createdBy: text("created_by").notNull(),
  submittedAt: ts("submitted_at"),
  approvedBy: text("approved_by"),
  approvalWaived: boolean("approval_waived").notNull().default(false),
  approvedAt: ts("approved_at"),
  issuedBy: text("issued_by"),
  issuedAt: ts("issued_at"),
  cancelReason: text("cancel_reason"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const poLines = pgTable("po_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  poId: uuid("po_id").notNull(),
  lineNo: integer("line_no").notNull(),
  requestItemId: uuid("request_item_id"),
  description: text("description").notNull(),
  quantity: qty("quantity").notNull(),
  unit: text("unit").notNull().default("each"),
  unitPrice: money("unit_price").notNull(),
  total: money("total").generatedAlwaysAs(sql`round(quantity * unit_price, 2)`),
  receivedQty: qty("received_qty").notNull(),
});
export const goodsReceipts = pgTable("goods_receipts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  requestId: uuid("request_id").notNull(),
  poId: uuid("po_id"),
  receivedOn: date("received_on").notNull(),
  deliveryNoteNo: text("delivery_note_no"),
  notes: text("notes"),
  receivedBy: text("received_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const goodsReceiptLines = pgTable("goods_receipt_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  receiptId: uuid("receipt_id").notNull(),
  poLineId: uuid("po_line_id"),
  requestItemId: uuid("request_item_id"),
  description: text("description").notNull(),
  quantityReceived: qty("quantity_received").notNull(),
  quantityRejected: qty("quantity_rejected").notNull(),
  conditionNote: text("condition_note"),
});

// ---------------------------------------------------------------- Phase 6: invoices and payments
export type InvoiceStatus = "received" | "approved" | "partially_paid" | "paid" | "rejected" | "cancelled";
export type MatchIssue = { code: string; message: string; line?: number };
export const invoices = pgTable("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  supplierInvoiceNo: text("supplier_invoice_no").notNull(),
  supplierId: uuid("supplier_id").notNull(),
  poId: uuid("po_id").notNull(),
  requestId: uuid("request_id").notNull(),
  invoiceDate: date("invoice_date").notNull(),
  dueDate: date("due_date"),
  currency: char("currency", { length: 3 }).notNull(),
  subtotal: money("subtotal").notNull(),
  taxAmount: money("tax_amount").notNull(),
  total: money("total").generatedAlwaysAs(sql`subtotal + tax_amount`),
  status: text("status").$type<InvoiceStatus>().notNull().default("received"),
  matchStatus: text("match_status").$type<"matched" | "discrepancy">().notNull(),
  matchIssues: jsonb("match_issues").$type<MatchIssue[]>().notNull(),
  overrideReason: text("override_reason"),
  notes: text("notes"),
  enteredBy: text("entered_by").notNull(),
  approvedBy: text("approved_by"),
  approvalWaived: boolean("approval_waived").notNull().default(false),
  approvedAt: ts("approved_at"),
  rejectedReason: text("rejected_reason"),
  cancelReason: text("cancel_reason"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const invoiceLines = pgTable("invoice_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  lineNo: integer("line_no").notNull(),
  poLineId: uuid("po_line_id"),
  description: text("description").notNull(),
  quantity: qty("quantity").notNull(),
  unitPrice: money("unit_price").notNull(),
  total: money("total").generatedAlwaysAs(sql`round(quantity * unit_price, 2)`),
});
export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  number: text("number").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  amount: money("amount").notNull(),
  paidOn: date("paid_on").notNull(),
  method: text("method").$type<"bank_transfer" | "cheque" | "cash" | "card" | "other">().notNull(),
  reference: text("reference"),
  notes: text("notes"),
  status: text("status").$type<"recorded" | "voided">().notNull().default("recorded"),
  voidReason: text("void_reason"),
  recordedBy: text("recorded_by").notNull(),
  voidedBy: text("voided_by"),
  voidedAt: ts("voided_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------------------------
// Phase 9: fixed asset register and consumable stock (0011_assets_stock.sql)
export type AssetStatus = "in_use" | "in_storage" | "under_repair" | "lost" | "disposed";
export type DisposalMethod = "sold" | "scrapped" | "donated" | "written_off" | "transferred_out";
const cost4 = (name: string) => _numeric(name, { precision: 18, scale: 4 });
export const assets = pgTable("assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  tag: text("tag").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  serialNo: text("serial_no"),
  departmentId: uuid("department_id"),
  location: text("location"),
  custodian: text("custodian"),
  supplierId: uuid("supplier_id"),
  requestId: uuid("request_id"),
  reference: text("reference"),
  acquiredOn: date("acquired_on").notNull(),
  cost: money("cost").notNull(),
  residualValue: money("residual_value").notNull().default("0"),
  depreciationMethod: text("depreciation_method").$type<"straight_line" | "none">().notNull().default("straight_line"),
  usefulLifeMonths: integer("useful_life_months"),
  warrantyUntil: date("warranty_until"),
  condition: text("condition").$type<"new" | "good" | "fair" | "poor">().notNull().default("good"),
  status: text("status").$type<AssetStatus>().notNull().default("in_use"),
  disposedOn: date("disposed_on"),
  disposalMethod: text("disposal_method").$type<DisposalMethod>(),
  disposalProceeds: money("disposal_proceeds"),
  disposalReason: text("disposal_reason"),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const assetEvents = pgTable("asset_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orgId: uuid("org_id").notNull(),
  assetId: uuid("asset_id").notNull(),
  eventType: text("event_type").$type<"registered" | "updated" | "transferred" | "status_changed" | "maintenance" | "note" | "disposed">().notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  note: text("note"),
  cost: money("cost"),
  actorUserId: text("actor_user_id").notNull(),
  occurredOn: date("occurred_on").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export const stockItems = pgTable("stock_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  category: text("category"),
  unit: text("unit").notNull(),
  location: text("location"),
  reorderLevel: qty("reorder_level").notNull().default("0"),
  reorderQty: qty("reorder_qty"),
  onHand: qty("on_hand").notNull().default("0"),
  avgCost: cost4("avg_cost").notNull().default("0"),
  active: boolean("active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const stockMovements = pgTable("stock_movements", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orgId: uuid("org_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").$type<"receipt" | "issue" | "adjustment">().notNull(),
  quantity: qty("quantity").notNull(),
  unitCost: cost4("unit_cost"),
  value: money("value"),
  balanceAfter: qty("balance_after"),
  departmentId: uuid("department_id"),
  issuedTo: text("issued_to"),
  supplierId: uuid("supplier_id"),
  reference: text("reference"),
  note: text("note"),
  occurredOn: date("occurred_on").notNull(),
  recordedBy: text("recorded_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
