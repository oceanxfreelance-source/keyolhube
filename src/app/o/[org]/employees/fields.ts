import type { FieldDef } from "@/ui/GenericForm";
import type { EmployeeView } from "@/modules/hr/service";

type Opts = { departments: { id: string; name: string }[]; managers: { id: string; name: string }[]; members: { id: string; name: string; email: string }[]; nextNo?: string };
const none = (label: string) => ({ value: "", label });

export function employeeFields(o: Opts, e: Partial<EmployeeView> = {}, canSalary = false): FieldDef[] {
  return [
    { name: "employeeNo", label: "Employee number", defaultValue: e.employeeNo ?? o.nextNo, placeholder: "e.g. EMP001" },
    { name: "fullName", label: "Full name", defaultValue: e.fullName },
    { name: "preferredName", label: "Preferred name", defaultValue: e.preferredName },
    { name: "gender", label: "Gender", type: "select", defaultValue: e.gender ?? "", options: [none("Not recorded"), { value: "female", label: "Female" }, { value: "male", label: "Male" }] },
    { name: "dateOfBirth", label: "Date of birth", type: "date", defaultValue: e.dateOfBirth },
    { name: "nationality", label: "Nationality (2 letters)", defaultValue: e.nationality ?? "MV", maxLength: 2, hint: "MV for Maldivian. Others are treated as expatriates." },
    { name: "nationalId", label: "National ID card number", defaultValue: e.nationalId, placeholder: "e.g. A123456" },
    { name: "passportNo", label: "Passport number", defaultValue: e.passportNo },
    { name: "passportExpiry", label: "Passport expiry", type: "date", defaultValue: e.passportExpiry },
    { name: "workPermitNo", label: "Work permit number", defaultValue: e.workPermitNo, hint: "Expatriates" },
    { name: "workPermitExpiry", label: "Work permit expiry", type: "date", defaultValue: e.workPermitExpiry },
    { name: "visaExpiry", label: "Visa expiry", type: "date", defaultValue: e.visaExpiry },
    { name: "email", label: "Email", type: "email", defaultValue: e.email },
    { name: "phone", label: "Phone", defaultValue: e.phone },
    { name: "emergencyContact", label: "Emergency contact", defaultValue: e.emergencyContact },
    { name: "emergencyPhone", label: "Emergency phone", defaultValue: e.emergencyPhone },
    { name: "address", label: "Address", type: "textarea", defaultValue: e.address, full: true },
    { name: "departmentId", label: "Department", type: "select", defaultValue: e.departmentId ?? "", options: [none("No department"), ...o.departments.map((d) => ({ value: d.id, label: d.name }))] },
    { name: "jobTitle", label: "Job title", defaultValue: e.jobTitle },
    { name: "managerId", label: "Supervisor (approves their leave)", type: "select", defaultValue: e.managerId ?? "", options: [none("No supervisor (HR approves)"), ...o.managers.map((d) => ({ value: d.id, label: d.name }))] },
    { name: "employmentType", label: "Employment type", type: "select", defaultValue: e.employmentType ?? "permanent", options: [{ value: "permanent", label: "Permanent" }, { value: "contract", label: "Fixed-term contract" }, { value: "part_time", label: "Part time" }, { value: "intern", label: "Intern" }, { value: "casual", label: "Casual" }] },
    { name: "joinDate", label: "Joined on", type: "date", defaultValue: e.joinDate },
    { name: "probationEnd", label: "Probation ends", type: "date", defaultValue: e.probationEnd },
    { name: "contractEnd", label: "Contract ends", type: "date", defaultValue: e.contractEnd },
    { name: "memberId", label: "User account (for self-service)", type: "select", defaultValue: e.memberId ?? "", hint: "Lets the employee sign in, see their record and request leave.", options: [none("Not linked"), ...o.members.map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))] },
    ...(canSalary ? [
      { name: "basicSalary", label: "Basic salary (monthly)", type: "money" as const, defaultValue: e.basicSalary ?? "", hint: "Pension is calculated on the basic salary." },
      { name: "serviceChargePoints", label: "Service charge points", type: "text" as const, defaultValue: e.serviceChargePoints != null ? String(Number(e.serviceChargePoints)) : "1", hint: "Their share of service charge: 1 standard, 1.5 supervisor, 0.5 trainee, 0 not eligible." },
      { name: "pensionEnrolled", label: "Enrolled in the Maldives Retirement Pension Scheme", type: "checkbox" as const, defaultChecked: e.pensionEnrolled ?? true, hint: "Required for Maldivians; optional for expatriates." },
    ] : []),
  ];
}
