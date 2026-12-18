import type { ModulePermission, PermissionsMap } from "../db/schema.ts";

export const HRMS_MODULES = [
  { key: "overview", label: "Dashboard & Overview" },
  { key: "employees", label: "Employees" },
  { key: "organization", label: "Organization" },
  { key: "attendance", label: "Attendance & Biometric" },
  { key: "shifts", label: "Shifts & Roster" },
  { key: "leave", label: "Leave Management" },
  { key: "ess", label: "My Workspace (ESS)" },
  { key: "mss", label: "Team Workspace (MSS)" },
  { key: "announcements", label: "Announcements" },
  { key: "roles", label: "Access & Roles" },
  { key: "settings", label: "Settings & Reports" },
] as const;

const fullAccess = (): ModulePermission => ({
  create: true,
  read: true,
  update: true,
  delete: true,
  approve: true,
  reject: true,
  export: true,
});

const readOnly = (canExport = false): ModulePermission => ({
  create: false,
  read: true,
  update: false,
  delete: false,
  approve: false,
  reject: false,
  export: canExport,
});

const noAccess = (): ModulePermission => ({
  create: false,
  read: false,
  update: false,
  delete: false,
  approve: false,
  reject: false,
  export: false,
});

export const DEFAULT_ROLE_DEFINITIONS: Array<{
  name: string;
  slug: string;
  description: string;
  permissions: PermissionsMap;
}> = [
  {
    name: "Super Admin",
    slug: "super_admin",
    description: "Platform-wide administrator across all tenant organizations.",
    permissions: {
      overview: fullAccess(),
      employees: fullAccess(),
      organization: fullAccess(),
      attendance: fullAccess(),
      shifts: fullAccess(),
      leave: fullAccess(),
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: fullAccess(),
      roles: fullAccess(),
      settings: fullAccess(),
    },
  },
  {
    name: "Organisation Owner",
    slug: "org_owner",
    description: "Highest customer-level owner with full administrative control within their own organisation.",
    permissions: {
      overview: fullAccess(),
      employees: fullAccess(),
      organization: fullAccess(),
      attendance: fullAccess(),
      shifts: fullAccess(),
      leave: fullAccess(),
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: fullAccess(),
      roles: fullAccess(),
      settings: fullAccess(),
    },
  },
  {
    name: "Organization Admin",
    slug: "org_admin",
    description: "Full administrative access within the assigned organization tenant.",
    permissions: {
      overview: fullAccess(),
      employees: fullAccess(),
      organization: fullAccess(),
      attendance: fullAccess(),
      shifts: fullAccess(),
      leave: fullAccess(),
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: fullAccess(),
      roles: fullAccess(),
      settings: fullAccess(),
    },
  },
  {
    name: "HR Admin",
    slug: "hr_admin",
    description: "Manages employees, attendance, shifts, leave policies, and announcements.",
    permissions: {
      overview: fullAccess(),
      employees: fullAccess(),
      organization: { create: true, read: true, update: true, delete: false, export: true },
      attendance: fullAccess(),
      shifts: fullAccess(),
      leave: fullAccess(),
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: fullAccess(),
      roles: readOnly(true),
      settings: { create: false, read: true, update: true, delete: false, export: true },
    },
  },
  {
    name: "HR Executive",
    slug: "hr_executive",
    description: "Operational HR access for onboarding, attendance entries, and leave coordination.",
    permissions: {
      overview: readOnly(true),
      employees: { create: true, read: true, update: true, delete: false, export: true },
      organization: readOnly(false),
      attendance: { create: true, read: true, update: true, delete: false, approve: false, reject: false, export: true },
      shifts: { create: true, read: true, update: true, delete: false, approve: false, reject: false, export: true },
      leave: { create: true, read: true, update: true, delete: false, approve: false, reject: false, export: true },
      ess: fullAccess(),
      mss: noAccess(),
      announcements: { create: true, read: true, update: true, delete: false },
      roles: noAccess(),
      settings: readOnly(true),
    },
  },
  {
    name: "Department Manager",
    slug: "department_manager",
    description: "Manages department team attendance, rosters, and approves leave/shift requests.",
    permissions: {
      overview: readOnly(true),
      employees: readOnly(true),
      organization: readOnly(false),
      attendance: { create: false, read: true, update: true, delete: false, approve: true, reject: true, export: true },
      shifts: { create: true, read: true, update: true, delete: false, approve: true, reject: true, export: true },
      leave: { create: false, read: true, update: false, delete: false, approve: true, reject: true, export: true },
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: { create: true, read: true, update: false, delete: false },
      roles: noAccess(),
      settings: noAccess(),
    },
  },
  {
    name: "Reporting Manager",
    slug: "reporting_manager",
    description: "Direct supervisor with approval rights for direct reports.",
    permissions: {
      overview: readOnly(false),
      employees: readOnly(false),
      organization: readOnly(false),
      attendance: { create: false, read: true, update: false, delete: false, approve: true, reject: true, export: false },
      shifts: { create: false, read: true, update: false, delete: false, approve: true, reject: true, export: false },
      leave: { create: false, read: true, update: false, delete: false, approve: true, reject: true, export: false },
      ess: fullAccess(),
      mss: fullAccess(),
      announcements: readOnly(false),
      roles: noAccess(),
      settings: noAccess(),
    },
  },
  {
    name: "Employee",
    slug: "employee",
    description: "Standard self-service access for personal profile, attendance, shifts, and leave.",
    permissions: {
      overview: readOnly(false),
      employees: noAccess(),
      organization: readOnly(false),
      attendance: noAccess(),
      shifts: noAccess(),
      leave: noAccess(),
      ess: fullAccess(),
      mss: noAccess(),
      announcements: readOnly(false),
      roles: noAccess(),
      settings: noAccess(),
    },
  },
];

export function hasModulePermission(
  permissions: PermissionsMap | undefined,
  module: string,
  action: keyof ModulePermission
): boolean {
  if (!permissions) return false;
  const mod = permissions[module];
  if (!mod) return false;
  return Boolean(mod[action]);
}
