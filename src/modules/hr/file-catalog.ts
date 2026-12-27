// The employee personal file: the paper documents HR keeps for each employee, grouped the way an HR
// office files them. Stored as attachments on the employee; `kind` is the document type key.
// Documents the system produces itself (payslips, leave, letters, settlements) are listed under
// `inSystem` so HR can see that section is already paperless.

export type FileSection = { key: string; title: string; types: { key: string; label: string; core?: "all" | "local" | "expat" }[]; inSystem?: { label: string; path: string }[] };

export const EMPLOYEE_FILE: FileSection[] = [
  { key: "personal", title: "Personal file", types: [
    { key: "info_form", label: "Employee information form" },
    { key: "id_card", label: "National ID card copy", core: "local" },
    { key: "passport", label: "Passport copy", core: "expat" },
    { key: "work_permit", label: "Work permit", core: "expat" },
    { key: "cv", label: "CV / résumé", core: "all" },
    { key: "application", label: "Job application form" },
    { key: "certificate", label: "Educational certificates" },
    { key: "professional_cert", label: "Professional certificates" },
    { key: "reference", label: "Reference letters" },
    { key: "emergency_contact", label: "Emergency contact form" },
    { key: "bank_form", label: "Bank account details form" },
    { key: "medical", label: "Medical fitness certificate" },
  ], inSystem: [{ label: "Employee photograph", path: "" }] },
  { key: "recruitment", title: "Recruitment", types: [
    { key: "recruitment_request", label: "Recruitment request form" },
    { key: "vacancy", label: "Job vacancy announcement" },
    { key: "interview_eval", label: "Interview evaluation form" },
    { key: "assessment", label: "Candidate assessment form" },
    { key: "reference_check", label: "Reference check form" },
    { key: "offer_letter", label: "Job offer letter" },
    { key: "recruitment_approval", label: "Recruitment approval form" },
  ] },
  { key: "employment", title: "Employment", types: [
    { key: "contract", label: "Employment contract", core: "all" },
    { key: "appointment", label: "Appointment letter" },
    { key: "job_description", label: "Job description (signed)" },
    { key: "probation_eval", label: "Probation evaluation form" },
    { key: "probation_confirmation", label: "Probation confirmation letter" },
    { key: "contract_renewal", label: "Contract renewal letter" },
    { key: "contract_amendment", label: "Contract amendment" },
    { key: "promotion", label: "Promotion letter" },
    { key: "transfer", label: "Transfer letter" },
    { key: "salary_revision", label: "Salary revision letter" },
  ], inSystem: [{ label: "Employment and salary letters", path: "/letters" }] },
  { key: "attendance", title: "Attendance and leave", types: [
    { key: "medical_certificate", label: "Medical certificate" },
    { key: "leave_form", label: "Leave form (paper, before the system)" },
    { key: "overtime_form", label: "Overtime approval (paper)" },
  ], inSystem: [{ label: "Attendance, overtime and absences", path: "/attendance" }, { label: "Leave applications, approvals and balances", path: "/leave" }] },
  { key: "payroll", title: "Payroll and benefits", types: [
    { key: "salary_advance", label: "Salary advance application" },
    { key: "bonus_approval", label: "Bonus approval" },
    { key: "pension_form", label: "Pension registration form" },
  ], inSystem: [{ label: "Payslips, allowances, deductions and pension", path: "/payroll" }] },
  { key: "performance", title: "Performance and discipline", types: [
    { key: "appraisal", label: "Performance appraisal form" },
    { key: "improvement_plan", label: "Performance improvement plan" },
    { key: "warning", label: "Warning letter" },
    { key: "disciplinary", label: "Disciplinary report" },
    { key: "investigation", label: "Investigation report" },
    { key: "complaint", label: "Complaint or grievance" },
    { key: "recognition", label: "Recognition / achievement" },
  ] },
  { key: "training", title: "Training and development", types: [
    { key: "training_request", label: "Training request or approval" },
    { key: "training_certificate", label: "Training certificate" },
    { key: "skills_assessment", label: "Skills assessment" },
    { key: "development_plan", label: "Professional development plan" },
    { key: "training_evaluation", label: "Training evaluation" },
  ] },
  { key: "exit", title: "Leaving", types: [
    { key: "resignation", label: "Resignation letter" },
    { key: "resignation_acceptance", label: "Resignation acceptance letter" },
    { key: "termination", label: "Termination letter" },
    { key: "exit_interview", label: "Exit interview form" },
    { key: "clearance", label: "Clearance form" },
    { key: "property_return", label: "Company property return form" },
    { key: "handover", label: "Handover form" },
    { key: "experience_certificate", label: "Experience certificate" },
  ], inSystem: [{ label: "Final settlement", path: "" }] },
];

export const FILE_TYPE = new Map(EMPLOYEE_FILE.flatMap((s) => s.types.map((t) => [t.key, { ...t, section: s.key }] as const)));
/** Old document kinds from before the catalogue. */
export const fileTypeLabel = (kind: string) => FILE_TYPE.get(kind)?.label ?? (kind === "other" ? "Other" : kind.replace(/_/g, " "));
export const sectionOf = (kind: string) => FILE_TYPE.get(kind)?.section ?? "other";
export const isCore = (core: "all" | "local" | "expat" | undefined, maldivian: boolean) => core === "all" || (core === "local" && maldivian) || (core === "expat" && !maldivian);
