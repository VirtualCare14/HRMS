import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type ModulePermission = {
  create: boolean;
  read: boolean;
  update: boolean;
  delete: boolean;
  approve?: boolean;
  reject?: boolean;
  export?: boolean;
};

export type PermissionsMap = Record<string, ModulePermission>;

export const tenants = pgTable("tenants", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  workspaceCode: text("workspace_code").notNull().unique(),
  subdomain: text("subdomain").notNull().unique(),
  industry: text("industry").notNull().default("Technology"),
  logoUrl: text("logo_url"),
  website: text("website"),
  email: text("email"),
  phone: text("phone"),
  country: text("country"),
  state: text("state"),
  city: text("city"),
  address: text("address"),
  timezone: text("timezone").notNull().default("America/Los_Angeles"),
  workingDays: jsonb("working_days").$type<string[]>().notNull().default(["Mon", "Tue", "Wed", "Thu", "Fri"]),
  weeklyOffs: jsonb("weekly_offs").$type<string[]>().notNull().default(["Sat", "Sun"]),
  status: text("status").notNull().default("active"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  address: text("address"),
  timezone: text("timezone").notNull().default("UTC"),
  isHeadquarters: boolean("is_headquarters").notNull().default(false),
  managerUserId: integer("manager_user_id").references((): AnyPgColumn => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const departments = pgTable("departments", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  code: text("code").notNull(),
  headEmployeeId: integer("head_employee_id"),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const designations = pgTable("designations", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  departmentId: integer("department_id").references(() => departments.id),
  title: text("title").notNull(),
  level: text("level").notNull().default("L3"),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  permissions: jsonb("permissions").$type<PermissionsMap>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    uid: text("uid").notNull().unique(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    roleId: integer("role_id").references(() => roles.id).notNull(),
    email: text("email").notNull(),
    mobile: text("mobile"),
    passwordHash: text("password_hash"),
    fullName: text("full_name").notNull(),
    avatarUrl: text("avatar_url"),
    isActive: boolean("is_active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    lastLoginAt: timestamp("last_login_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_tenant_email_idx").on(table.tenantId, table.email),
  ]
);

export const userSessions = pgTable("user_sessions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  tokenId: text("token_id").notNull().unique(),
  refreshTokenHash: text("refresh_token_hash"),
  deviceInfo: text("device_info").notNull().default("Web Browser"),
  ipAddress: text("ip_address").notNull().default("127.0.0.1"),
  expiresAt: timestamp("expires_at").notNull(),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const loginHistory = pgTable("login_history", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  email: text("email").notNull(),
  method: text("method").notNull(),
  status: text("status").notNull(),
  ipAddress: text("ip_address").notNull().default("127.0.0.1"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const employees = pgTable(
  "employees",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    userId: integer("user_id").references(() => users.id),
    employeeCode: text("employee_code").notNull(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    dob: text("dob"),
    gender: text("gender"),
    address: text("address"),
    avatarUrl: text("avatar_url"),
    dateOfJoining: text("date_of_joining").notNull(),
    branchId: integer("branch_id").references(() => branches.id),
    departmentId: integer("department_id").references(() => departments.id),
    designationId: integer("designation_id").references(() => designations.id),
    reportingManagerId: integer("reporting_manager_id"),
    employmentType: text("employment_type").notNull().default("full_time"),
    employmentStatus: text("employment_status").notNull().default("active"),
    probationEndDate: text("probation_end_date"),
    confirmationDate: text("confirmation_date"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("employees_tenant_code_idx").on(table.tenantId, table.employeeCode),
  ]
);

export const employeeDocuments = pgTable("employee_documents", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  fileName: text("file_name").notNull(),
  fileUrl: text("file_url").notNull(),
  fileSize: text("file_size").notNull().default("124 KB"),
  verified: boolean("verified").notNull().default(false),
  status: text("status").notNull().default("pending"),
  rejectionReason: text("rejection_reason"),
  expiryDate: text("expiry_date"),
  isPolicyDocument: boolean("is_policy_document").notNull().default(false),
  acknowledgedAt: timestamp("acknowledged_at"),
  verifiedBy: integer("verified_by").references(() => users.id),
  verifiedAt: timestamp("verified_at"),
  uploadedBy: integer("uploaded_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const employmentHistory = pgTable("employment_history", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  eventType: text("event_type").notNull(),
  description: text("description").notNull(),
  previousValue: text("previous_value"),
  newValue: text("new_value"),
  effectiveDate: text("effective_date").notNull(),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const shifts = pgTable("shifts", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  shiftType: text("shift_type").notNull().default("fixed"),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  breakMinutes: integer("break_minutes").notNull().default(60),
  graceMinutes: integer("grace_minutes").notNull().default(15),
  lateAfterMinutes: integer("late_after_minutes").notNull().default(15),
  earlyDepartureMinutes: integer("early_departure_minutes").notNull().default(15),
  isOvernight: boolean("is_overnight").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const rosterAssignments = pgTable("roster_assignments", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  shiftId: integer("shift_id").references(() => shifts.id).notNull(),
  rosterDate: text("roster_date").notNull(),
  status: text("status").notNull().default("scheduled"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const shiftChangeRequests = pgTable("shift_change_requests", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  currentShiftId: integer("current_shift_id").references(() => shifts.id),
  requestedShiftId: integer("requested_shift_id").references(() => shifts.id).notNull(),
  effectiveDate: text("effective_date").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"),
  reviewedBy: integer("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const attendanceRecords = pgTable("attendance_records", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  attendanceDate: text("attendance_date").notNull(),
  shiftId: integer("shift_id").references(() => shifts.id),
  status: text("status").notNull().default("present"),
  firstIn: text("first_in"),
  lastOut: text("last_out"),
  breakMinutes: integer("break_minutes").notNull().default(60),
  workingHours: numeric("working_hours", { precision: 5, scale: 2 }).default("0"),
  isMissingPunch: boolean("is_missing_punch").notNull().default(false),
  isEarlyDeparture: boolean("is_early_departure").notNull().default(false),
  source: text("source").notNull().default("web_punch"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const attendanceRegularizations = pgTable("attendance_regularizations", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  attendanceDate: text("attendance_date").notNull(),
  requestedIn: text("requested_in").notNull(),
  requestedOut: text("requested_out").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"),
  reviewedBy: integer("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const biometricDevices = pgTable("biometric_devices", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  deviceName: text("device_name").notNull(),
  deviceIdentifier: text("device_identifier").notNull(),
  brand: text("text_brand").notNull(),
  model: text("model").notNull(),
  integrationMode: text("integration_mode").notNull().default("api"),
  endpointUrl: text("endpoint_url"),
  hasCredentials: boolean("has_credentials").notNull().default(false),
  connectionStatus: text("connection_status").notNull().default("pending_configuration"),
  lastSyncAt: timestamp("last_sync_at"),
  mappedEmployeesCount: integer("mapped_employees_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const holidays = pgTable("holidays", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  holidayDate: text("holiday_date").notNull(),
  holidayType: text("holiday_type").notNull().default("public"),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const leaveTypes = pgTable("leave_types", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  annualAllocation: numeric("annual_allocation", { precision: 5, scale: 1 }).notNull().default("12"),
  monthlyAccrual: numeric("monthly_accrual", { precision: 4, scale: 2 }).notNull().default("1"),
  carryForwardLimit: numeric("carry_forward_limit", { precision: 5, scale: 1 }).notNull().default("0"),
  allowHalfDay: boolean("allow_half_day").notNull().default(true),
  isPaid: boolean("is_paid").notNull().default(true),
  requiresDocument: boolean("requires_document").notNull().default(false),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const leaveBalances = pgTable("leave_balances", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  leaveTypeId: integer("leave_type_id").references(() => leaveTypes.id).notNull(),
  year: integer("year").notNull(),
  allocated: numeric("allocated", { precision: 5, scale: 1 }).notNull().default("0"),
  used: numeric("used", { precision: 5, scale: 1 }).notNull().default("0"),
  pending: numeric("pending", { precision: 5, scale: 1 }).notNull().default("0"),
  carriedForward: numeric("carried_forward", { precision: 5, scale: 1 }).notNull().default("0"),
});

export const leaveRequests = pgTable("leave_requests", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  leaveTypeId: integer("leave_type_id").references(() => leaveTypes.id).notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  totalDays: numeric("total_days", { precision: 4, scale: 1 }).notNull(),
  isHalfDay: boolean("is_half_day").notNull().default(false),
  halfDayPeriod: text("half_day_period"),
  reason: text("reason").notNull(),
  documentName: text("document_name"),
  status: text("status").notNull().default("pending"),
  approvalLevel: integer("approval_level").notNull().default(1),
  reviewedBy: integer("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const announcements = pgTable("announcements", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  audienceType: text("audience_type").notNull().default("organization"),
  targetDepartmentId: integer("target_department_id").references(() => departments.id),
  targetBranchId: integer("target_branch_id").references(() => branches.id),
  targetEmployeeIds: jsonb("target_employee_ids").$type<number[]>(),
  scheduledFor: text("scheduled_for"),
  expiresAt: text("expires_at"),
  requiresAck: boolean("requires_ack").notNull().default(false),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const announcementReads = pgTable("announcement_reads", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  announcementId: integer("announcement_id").references(() => announcements.id).notNull(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  readAt: timestamp("read_at").defaultNow().notNull(),
  acknowledgedAt: timestamp("acknowledged_at"),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  category: text("category").notNull().default("system"),
  linkPath: text("link_path"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
  actorUserId: integer("actor_user_id").references(() => users.id),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  details: jsonb("details").$type<Record<string, unknown>>(),
  ipAddress: text("ip_address").default("127.0.0.1"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ============================================================================
// Biometric Face Recognition & Anti-Spoofing (Templates encrypted at rest;
// raw face images are never stored in the database)
// ============================================================================

export const faceConsentRecords = pgTable(
  "face_consent_records",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    consentGiven: boolean("consent_given").notNull().default(false),
    policyVersion: text("policy_version").notNull(),
    consentedAt: timestamp("consented_at"),
    withdrawnAt: timestamp("withdrawn_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("face_consent_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const faceProfiles = pgTable(
  "face_profiles",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    encryptedTemplate: text("encrypted_template").notNull(),
    templateIv: text("template_iv").notNull(),
    templateAuthTag: text("template_auth_tag").notNull(),
    keyVersion: text("key_version").notNull().default("v1"),
    modelVersion: text("model_version").notNull(),
    status: text("status")
      .$type<"active" | "revoked" | "pending_reenroll">()
      .notNull()
      .default("active"),
    enrolledAt: timestamp("enrolled_at").defaultNow().notNull(),
    enrolledBy: integer("enrolled_by").references(() => users.id),
    revokedAt: timestamp("revoked_at"),
    revokedBy: integer("revoked_by").references(() => users.id),
    revokeReason: text("revoke_reason"),
  },
  (table) => [
    uniqueIndex("face_profiles_active_emp_idx")
      .on(table.tenantId, table.employeeId)
      .where(sql`${table.status} = 'active'`),
    index("face_profiles_tenant_emp_status_idx").on(
      table.tenantId,
      table.employeeId,
      table.status
    ),
    check(
      "face_profiles_status_check",
      sql`${table.status} IN ('active', 'revoked', 'pending_reenroll')`
    ),
  ]
);

export const faceVerificationAttempts = pgTable(
  "face_verification_attempts",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    action: text("action")
      .$type<"enroll" | "clock_in" | "clock_out">()
      .notNull(),
    outcome: text("outcome")
      .$type<"verified" | "mismatch" | "spoof_suspected" | "low_quality" | "error">()
      .notNull(),
    matchScore: numeric("match_score", { precision: 5, scale: 4 }),
    livenessScore: numeric("liveness_score", { precision: 5, scale: 4 }),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
  },
  (table) => [
    index("face_attempts_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("face_attempts_tenant_emp_idx").on(
      table.tenantId,
      table.employeeId,
      table.createdAt
    ),
    check(
      "face_attempts_action_check",
      sql`${table.action} IN ('enroll', 'clock_in', 'clock_out')`
    ),
    check(
      "face_attempts_outcome_check",
      sql`${table.outcome} IN ('verified', 'mismatch', 'spoof_suspected', 'low_quality', 'error')`
    ),
  ]
);

export const employeeFaceProfiles = pgTable(
  "employee_face_profiles",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull().unique(),
    faceDescriptor: jsonb("face_descriptor").$type<number[]>().notNull(),
    referenceImageUrl: text("reference_image_url"),
    enrolledAt: timestamp("enrolled_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    index("employee_face_profiles_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const attendanceFaceLogs = pgTable(
  "attendance_face_logs",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    attendanceId: integer("attendance_id").references(() => attendanceRecords.id),
    actionType: text("action_type").$type<"CHECK_IN" | "CHECK_OUT">().notNull(),
    matchScore: real("match_score"),
    livenessPassed: boolean("liveness_passed").notNull().default(false),
    livenessChallenges: jsonb("liveness_challenges").$type<string[]>().notNull().default([]),
    deviceInfo: text("device_info"),
    ipAddress: text("ip_address"),
    status: text("status")
      .$type<"VERIFIED" | "REJECTED_SPOOF" | "REJECTED_MISMATCH">()
      .notNull(),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("attendance_face_logs_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("attendance_face_logs_tenant_emp_idx").on(table.tenantId, table.employeeId, table.createdAt),
  ]
);

export const attendanceCameras = pgTable(
  "attendance_cameras",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    name: text("name").notNull(),
    cameraType: text("camera_type")
      .$type<"WEBCAM" | "ONVIF_RTSP">()
      .notNull()
      .default("ONVIF_RTSP"),
    onvifHost: text("onvif_host"),
    onvifPort: integer("onvif_port").default(80),
    rtspUrl: text("rtsp_url"),
    username: text("username"),
    password: text("password"),
    branchId: integer("branch_id").references(() => branches.id),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("attendance_cameras_tenant_active_idx").on(table.tenantId, table.isActive),
  ]
);

// Platform-level operator identities (Orange Virtual Global Solutions).
// Strictly separate from customer tenant roles.
export const platformAdmins = pgTable(
  "platform_admins",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id).notNull().unique(),
    role: text("role")
      .$type<"platform_super_admin" | "platform_support">()
      .notNull()
      .default("platform_super_admin"),
    isActive: boolean("is_active").notNull().default(true),
    grantedBy: integer("granted_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => [
    index("platform_admins_user_active_idx").on(table.userId, table.isActive),
  ]
);

// ============================================================================
// Employee Self-Service (ESS) & Multi-Project Management
// No payroll, payslip, tax, or F&F calculation tables are included here.
// ============================================================================

export type EmergencyContactItem = {
  name: string;
  relationship: string;
  phone: string;
  email?: string;
};

export type FamilyMemberItem = {
  name: string;
  relationship: string;
  dob?: string;
  dependent?: boolean;
};

export type EducationItem = {
  degree: string;
  institution: string;
  fieldOfStudy?: string;
  yearOfPassing?: string;
  grade?: string;
};

export type PreviousEmploymentItem = {
  company: string;
  designation: string;
  startDate?: string;
  endDate?: string;
  reasonForLeaving?: string;
};

export type OnboardingChecklistItem = {
  key: string;
  label: string;
  category: string;
  completed: boolean;
  completedAt?: string | null;
  verifiedByHr?: boolean;
  hrNotes?: string | null;
};

export type PolicyAckItem = {
  key: string;
  title: string;
  acceptedAt: string;
};

export type InductionItem = {
  title: string;
  date: string;
  host?: string;
  location?: string;
};

export type ProjectMilestoneItem = {
  title: string;
  dueDate?: string;
  status: "pending" | "in_progress" | "completed";
};

export type ExitChecklistItem = {
  key: string;
  label: string;
  category: string;
  completed: boolean;
  completedAt?: string | null;
  notes?: string | null;
};

export type ClearanceEntry = {
  status: "pending" | "cleared" | "issue";
  clearedBy?: string | null;
  clearedAt?: string | null;
  notes?: string | null;
};

export type ExitClearances = {
  it: ClearanceEntry;
  admin: ClearanceEntry;
  department: ClearanceEntry;
  finance: ClearanceEntry;
  assets: ClearanceEntry;
};

export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    branchId: integer("branch_id").references(() => branches.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    description: text("description"),
    objectives: text("objectives"),
    clientName: text("client_name"),
    isClientConfidential: boolean("is_client_confidential").notNull().default(false),
    projectManagerId: integer("project_manager_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    location: text("location"),
    techStack: jsonb("tech_stack").$type<string[]>().notNull().default([]),
    milestones: jsonb("milestones").$type<ProjectMilestoneItem[]>().notNull().default([]),
    startDate: text("start_date").notNull(),
    expectedEndDate: text("expected_end_date"),
    status: text("status").notNull().default("active"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("projects_tenant_code_idx").on(table.tenantId, table.code),
    index("projects_tenant_status_idx").on(table.tenantId, table.status),
  ]
);

export const projectAssignments = pgTable(
  "project_assignments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    role: text("role").notNull(),
    projectManagerId: integer("project_manager_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    joiningDate: text("joining_date").notNull(),
    startDate: text("start_date").notNull(),
    expectedEndDate: text("expected_end_date"),
    actualEndDate: text("actual_end_date"),
    allocationPct: integer("allocation_pct").notNull().default(100),
    workLocation: text("work_location"),
    responsibilities: text("responsibilities"),
    remarks: text("remarks"),
    releaseReason: text("release_reason"),
    status: text("status").notNull().default("active"),
    assignedBy: integer("assigned_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("proj_assign_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
    index("proj_assign_tenant_proj_idx").on(table.tenantId, table.projectId, table.status),
    check("proj_assign_alloc_check", sql`${table.allocationPct} >= 1 AND ${table.allocationPct} <= 100`),
  ]
);

export const projectChangeRequests = pgTable(
  "project_change_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    assignmentId: integer("assignment_id").references(() => projectAssignments.id, {
      onDelete: "set null",
    }),
    currentProjectId: integer("current_project_id").references(() => projects.id).notNull(),
    requestedProjectId: integer("requested_project_id").references(() => projects.id),
    reasonCategory: text("reason_category").notNull().default("other"),
    reason: text("reason").notNull(),
    preferredEffectiveDate: text("preferred_effective_date").notNull(),
    remarks: text("remarks"),
    status: text("status").notNull().default("pending"),
    pmReviewedBy: integer("pm_reviewed_by").references(() => users.id),
    pmReviewedAt: timestamp("pm_reviewed_at"),
    pmNotes: text("pm_notes"),
    hrReviewedBy: integer("hr_reviewed_by").references(() => users.id),
    hrReviewedAt: timestamp("hr_reviewed_at"),
    hrNotes: text("hr_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("proj_chg_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const employeeExtendedProfiles = pgTable(
  "employee_extended_profiles",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull().unique(),
    alternatePhone: text("alternate_phone"),
    personalEmail: text("personal_email"),
    bloodGroup: text("blood_group"),
    maritalStatus: text("marital_status"),
    nationality: text("nationality"),
    currentAddress: text("current_address"),
    permanentAddress: text("permanent_address"),
    emergencyContacts: jsonb("emergency_contacts").$type<EmergencyContactItem[]>().notNull().default([]),
    familyMembers: jsonb("family_members").$type<FamilyMemberItem[]>().notNull().default([]),
    educationHistory: jsonb("education_history").$type<EducationItem[]>().notNull().default([]),
    previousEmployments: jsonb("previous_employments").$type<PreviousEmploymentItem[]>().notNull().default([]),
    bankAccountHolder: text("bank_account_holder"),
    bankName: text("bank_name"),
    bankAccountNumber: text("bank_account_number"),
    bankIfscCode: text("bank_ifsc_code"),
    panNumber: text("pan_number"),
    nationalIdNumber: text("national_id_number"),
    nomineeName: text("nominee_name"),
    nomineeRelation: text("nominee_relation"),
    nomineeSharePct: integer("nominee_share_pct"),
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("emp_ext_profile_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const profileChangeRequests = pgTable(
  "profile_change_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    section: text("section").notNull(),
    fieldChanges: jsonb("field_changes")
      .$type<Array<{ field: string; currentValue: string | null; requestedValue: string }>>()
      .notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    reviewNotes: text("review_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("prof_chg_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const onboardingRecords = pgTable(
  "onboarding_records",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull().unique(),
    lifecycleStage: text("lifecycle_stage").notNull().default("active"),
    offerTitle: text("offer_title"),
    offerSummary: text("offer_summary"),
    offerIssuedAt: timestamp("offer_issued_at"),
    offerStatus: text("offer_status").notNull().default("accepted"),
    offerRespondedAt: timestamp("offer_responded_at"),
    offerNotes: text("offer_notes"),
    inductionSchedule: jsonb("induction_schedule").$type<InductionItem[]>().notNull().default([]),
    acknowledgedPolicies: jsonb("acknowledged_policies").$type<PolicyAckItem[]>().notNull().default([]),
    checklist: jsonb("checklist").$type<OnboardingChecklistItem[]>().notNull().default([]),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("onboarding_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const documentRequests = pgTable(
  "document_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    documentType: text("document_type").notNull(),
    purpose: text("purpose").notNull(),
    status: text("status").notNull().default("pending"),
    fulfilledDocumentId: integer("fulfilled_document_id").references(() => employeeDocuments.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    reviewNotes: text("review_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("doc_req_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const essAttendanceRequests = pgTable(
  "ess_attendance_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    requestType: text("request_type").notNull(), // wfh | on_duty | comp_off
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    reviewNotes: text("review_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ess_att_req_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const assets = pgTable(
  "assets",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    assetTag: text("asset_tag").notNull(),
    category: text("category").notNull().default("laptop"),
    name: text("name").notNull(),
    brand: text("brand"),
    model: text("model"),
    serialNumber: text("serial_number"),
    assignedEmployeeId: integer("assigned_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    issuedDate: text("issued_date"),
    returnedDate: text("returned_date"),
    acknowledgedAt: timestamp("acknowledged_at"),
    condition: text("condition").notNull().default("good"),
    clearanceStatus: text("clearance_status").notNull().default("assigned"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("assets_tenant_tag_idx").on(table.tenantId, table.assetTag),
    index("assets_tenant_emp_idx").on(table.tenantId, table.assignedEmployeeId),
  ]
);

export const assetRequests = pgTable(
  "asset_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    assetId: integer("asset_id").references(() => assets.id, { onDelete: "set null" }),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    requestType: text("request_type").notNull(), // issue | return | new_asset
    description: text("description").notNull(),
    status: text("status").notNull().default("pending"),
    resolutionNotes: text("resolution_notes"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("asset_req_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const expenses = pgTable(
  "expenses",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    category: text("category").notNull(), // travel | food | fuel | accommodation | mobile_internet | other
    title: text("title").notNull(),
    expenseDate: text("expense_date").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("INR"),
    receiptFileName: text("receipt_file_name"),
    description: text("description"),
    status: text("status").notNull().default("pending"),
    rejectionReason: text("rejection_reason"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("expenses_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const performanceGoals = pgTable(
  "performance_goals",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    cycle: text("cycle").notNull().default("2026-Q4"),
    title: text("title").notNull(),
    kpiMetric: text("kpi_metric"),
    targetValue: text("target_value"),
    currentValue: text("current_value"),
    progressPct: integer("progress_pct").notNull().default(0),
    category: text("category").notNull().default("goal"), // goal | kpi | development
    dueDate: text("due_date"),
    status: text("status").notNull().default("active"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("perf_goals_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const performanceReviews = pgTable(
  "performance_reviews",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    cycle: text("cycle").notNull(),
    selfRating: integer("self_rating"),
    selfAppraisal: text("self_appraisal"),
    managerRating: integer("manager_rating"),
    managerFeedback: text("manager_feedback"),
    hrPrivateNotes: text("hr_private_notes"),
    peerFeedback: jsonb("peer_feedback")
      .$type<Array<{ fromName: string; feedback: string; createdAt: string }>>()
      .notNull()
      .default([]),
    status: text("status").notNull().default("draft"),
    submittedAt: timestamp("submitted_at"),
    reviewedBy: integer("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("perf_rev_tenant_emp_idx").on(table.tenantId, table.employeeId),
  ]
);

export const trainings = pgTable(
  "trainings",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    title: text("title").notNull(),
    category: text("category").notNull().default("Technical"),
    provider: text("provider"),
    description: text("description"),
    scheduledDate: text("scheduled_date").notNull(),
    durationHours: numeric("duration_hours", { precision: 5, scale: 1 }).notNull().default("2.0"),
    isMandatory: boolean("is_mandatory").notNull().default(false),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("trainings_tenant_date_idx").on(table.tenantId, table.scheduledDate),
  ]
);

export const trainingAssignments = pgTable(
  "training_assignments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    trainingId: integer("training_id").references(() => trainings.id, { onDelete: "cascade" }).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    status: text("status").notNull().default("assigned"), // assigned | in_progress | completed
    completionDate: text("completion_date"),
    certificateFileName: text("certificate_file_name"),
    certificateUrl: text("certificate_url"),
    score: text("score"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("training_assign_unique_idx").on(table.tenantId, table.trainingId, table.employeeId),
  ]
);

export const helpdeskTickets = pgTable(
  "helpdesk_tickets",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    ticketCode: text("ticket_code").notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    category: text("category").notNull(),
    priority: text("priority").notNull().default("medium"),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    attachmentName: text("attachment_name"),
    assignedDepartmentId: integer("assigned_department_id").references(() => departments.id),
    assignedToUserId: integer("assigned_to_user_id").references(() => users.id),
    status: text("status").notNull().default("open"),
    slaDueAt: timestamp("sla_due_at"),
    resolutionNotes: text("resolution_notes"),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("helpdesk_tenant_code_idx").on(table.tenantId, table.ticketCode),
    index("helpdesk_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

export const helpdeskComments = pgTable(
  "helpdesk_comments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    ticketId: integer("ticket_id").references(() => helpdeskTickets.id, { onDelete: "cascade" }).notNull(),
    authorUserId: integer("author_user_id").references(() => users.id).notNull(),
    authorName: text("author_name").notNull(),
    isInternal: boolean("is_internal").notNull().default(false),
    message: text("message").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("helpdesk_comments_ticket_idx").on(table.tenantId, table.ticketId),
  ]
);

export const exitRequests = pgTable(
  "exit_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id).notNull(),
    resignationDate: text("resignation_date").notNull(),
    proposedLastWorkingDay: text("proposed_last_working_day").notNull(),
    approvedLastWorkingDay: text("approved_last_working_day"),
    noticePeriodDays: integer("notice_period_days").notNull().default(30),
    reasonCategory: text("reason_category").notNull().default("career_growth"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("submitted"),
    managerReviewedBy: integer("manager_reviewed_by").references(() => users.id),
    managerReviewedAt: timestamp("manager_reviewed_at"),
    managerNotes: text("manager_notes"),
    hrReviewedBy: integer("hr_reviewed_by").references(() => users.id),
    hrReviewedAt: timestamp("hr_reviewed_at"),
    hrNotes: text("hr_notes"),
    checklist: jsonb("checklist").$type<ExitChecklistItem[]>().notNull().default([]),
    clearances: jsonb("clearances").$type<ExitClearances>().notNull(),
    exitInterview: jsonb("exit_interview").$type<{
      rating?: number;
      reasonDetails?: string;
      feedback?: string;
      submittedAt?: string;
    }>(),
    handoverNotes: text("handover_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("exit_req_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
  ]
);

// ============================================================================
// Dynamic & Unlimited Organizational Hierarchy Management
// Supports any tenant-defined depth (1, 2, 3, 4, 5+ levels) with zero
// hardcoded level names. Fully backward-compatible with legacy departments.
// ============================================================================

export const orgHierarchyLevels = pgTable(
  "org_hierarchy_levels",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    levelName: text("level_name").notNull(),
    displayName: text("display_name").notNull(),
    pluralName: text("plural_name").notNull(),
    description: text("description"),
    displayOrder: integer("display_order").notNull().default(0),
    parentLevelId: integer("parent_level_id").references(
      (): AnyPgColumn => orgHierarchyLevels.id,
      { onDelete: "restrict" }
    ),
    isRequired: boolean("is_required").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    showInEmployeeForm: boolean("show_in_employee_form").notNull().default(true),
    showInReports: boolean("show_in_reports").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("org_hierarchy_levels_tenant_name_idx").on(table.tenantId, table.levelName),
    index("org_hierarchy_levels_tenant_order_idx").on(table.tenantId, table.displayOrder),
  ]
);

export const orgUnits = pgTable(
  "org_units",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    levelId: integer("level_id").references(() => orgHierarchyLevels.id, { onDelete: "restrict" }).notNull(),
    parentUnitId: integer("parent_unit_id").references(
      (): AnyPgColumn => orgUnits.id,
      { onDelete: "restrict" }
    ),
    branchId: integer("branch_id").references(() => branches.id, { onDelete: "set null" }),
    unitName: text("unit_name").notNull(),
    unitCode: text("unit_code").notNull(),
    unitHeadEmployeeId: integer("unit_head_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    description: text("description"),
    status: text("status").$type<"active" | "inactive">().notNull().default("active"),
    legacyDepartmentId: integer("legacy_department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("org_units_tenant_code_idx").on(table.tenantId, table.unitCode),
    index("org_units_tenant_level_idx").on(table.tenantId, table.levelId),
    index("org_units_tenant_parent_idx").on(table.tenantId, table.parentUnitId),
    index("org_units_tenant_status_idx").on(table.tenantId, table.status),
    index("org_units_tenant_legacy_dept_idx").on(table.tenantId, table.legacyDepartmentId),
    check("org_units_status_check", sql`${table.status} IN ('active', 'inactive')`),
  ]
);

export const orgUnitHeadHistory = pgTable(
  "org_unit_head_history",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    orgUnitId: integer("org_unit_id").references(() => orgUnits.id, { onDelete: "cascade" }).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "set null" }),
    action: text("action").$type<"assigned" | "changed" | "removed">().notNull(),
    effectiveFrom: text("effective_from").notNull(),
    effectiveTo: text("effective_to"),
    changedBy: integer("changed_by").references(() => users.id, { onDelete: "set null" }),
    remarks: text("remarks"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("org_unit_head_history_tenant_unit_idx").on(table.tenantId, table.orgUnitId, table.createdAt),
    check("org_unit_head_action_check", sql`${table.action} IN ('assigned', 'changed', 'removed')`),
  ]
);

export const employeeOrgAssignments = pgTable(
  "employee_org_assignments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    organizationalUnitId: integer("organizational_unit_id").references(() => orgUnits.id, {
      onDelete: "restrict",
    }).notNull(),
    effectiveFrom: text("effective_from").notNull(),
    effectiveTo: text("effective_to"),
    assignedBy: integer("assigned_by").references(() => users.id, { onDelete: "set null" }),
    remarks: text("remarks"),
    status: text("status").$type<"active" | "transferred" | "ended">().notNull().default("active"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("emp_org_assign_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
    index("emp_org_assign_tenant_unit_idx").on(table.tenantId, table.organizationalUnitId, table.status),
    check("emp_org_assign_status_check", sql`${table.status} IN ('active', 'transferred', 'ended')`),
  ]
);

export const orgTransferRequests = pgTable(
  "org_transfer_requests",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id).notNull(),
    employeeId: integer("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    fromUnitId: integer("from_unit_id").references(() => orgUnits.id, { onDelete: "set null" }),
    toUnitId: integer("to_unit_id").references(() => orgUnits.id, { onDelete: "restrict" }).notNull(),
    effectiveDate: text("effective_date").notNull(),
    reason: text("reason").notNull(),
    remarks: text("remarks"),
    status: text("status")
      .$type<"pending" | "approved" | "rejected" | "completed">()
      .notNull()
      .default("pending"),
    requestedBy: integer("requested_by").references(() => users.id, { onDelete: "set null" }),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    reviewNotes: text("review_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("org_transfer_tenant_emp_idx").on(table.tenantId, table.employeeId, table.status),
    index("org_transfer_tenant_status_idx").on(table.tenantId, table.status),
    check(
      "org_transfer_status_check",
      sql`${table.status} IN ('pending', 'approved', 'rejected', 'completed')`
    ),
  ]
);

