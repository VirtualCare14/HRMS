import { sql } from "drizzle-orm";
import {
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
