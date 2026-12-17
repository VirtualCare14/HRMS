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

export type Row = Record<string, any> & { id: number };
export type ColumnDescriptor = {
  readonly collection: string;
  readonly field: string;
};
export type TableDescriptor = {
  readonly collection: string;
  readonly fields: readonly string[];
  readonly defaults: Readonly<Record<string, unknown>>;
  readonly $inferSelect: Row;
  readonly $inferInsert: Partial<Row>;
} & Record<string, ColumnDescriptor>;

function defineTable(
  collection: string,
  fields: string,
  defaults: Record<string, unknown> = {}
): TableDescriptor {
  const fieldNames = fields.split(/\s+/).filter(Boolean);
  const table = Object.fromEntries(
    fieldNames.map((field) => [field, { collection, field }])
  ) as TableDescriptor;
  Object.defineProperties(table, {
    collection: { value: collection },
    fields: { value: fieldNames },
    defaults: { value: defaults },
    $inferSelect: { value: undefined },
    $inferInsert: { value: undefined },
  });
  return table;
}

export const tenants = defineTable(
  "tenants",
  "id name workspaceCode subdomain industry logoUrl website email phone address timezone workingDays weeklyOffs status isDemo createdAt",
  {
    industry: "Technology",
    timezone: "America/Los_Angeles",
    workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    weeklyOffs: ["Sat", "Sun"],
    status: "active",
    isDemo: false,
  }
);
export const branches = defineTable("branches", "id tenantId name code city country address timezone isHeadquarters createdAt", {
  timezone: "UTC",
  isHeadquarters: false,
});
export const departments = defineTable("departments", "id tenantId branchId name code headEmployeeId description createdAt");
export const designations = defineTable("designations", "id tenantId departmentId title level description createdAt", {
  level: "L3",
});
export const roles = defineTable("roles", "id tenantId name slug description isSystem permissions createdAt", {
  isSystem: false,
});
export const users = defineTable(
  "users",
  "id uid tenantId roleId email mobile passwordHash fullName avatarUrl isActive isDemo lastLoginAt createdAt",
  { isActive: true, isDemo: false }
);
export const userSessions = defineTable(
  "user_sessions",
  "id userId tenantId tokenId refreshTokenHash deviceInfo ipAddress expiresAt revokedAt createdAt",
  { deviceInfo: "Web Browser", ipAddress: "127.0.0.1" }
);
export const loginHistory = defineTable(
  "login_history",
  "id userId tenantId email method status ipAddress userAgent createdAt",
  { ipAddress: "127.0.0.1" }
);
export const employees = defineTable(
  "employees",
  "id tenantId userId employeeCode fullName email phone dob gender address avatarUrl dateOfJoining branchId departmentId designationId reportingManagerId employmentType employmentStatus probationEndDate confirmationDate isDemo createdAt",
  { employmentType: "full_time", employmentStatus: "active", isDemo: false }
);
export const employeeDocuments = defineTable(
  "employee_documents",
  "id tenantId employeeId category title fileName fileUrl fileSize verified uploadedBy createdAt",
  { fileSize: "124 KB", verified: false }
);
export const employmentHistory = defineTable(
  "employment_history",
  "id tenantId employeeId eventType description previousValue newValue effectiveDate createdBy createdAt"
);
export const shifts = defineTable(
  "shifts",
  "id tenantId name code shiftType startTime endTime breakMinutes graceMinutes lateAfterMinutes earlyDepartureMinutes isOvernight createdAt",
  {
    shiftType: "fixed",
    breakMinutes: 60,
    graceMinutes: 15,
    lateAfterMinutes: 15,
    earlyDepartureMinutes: 15,
    isOvernight: false,
  }
);
export const rosterAssignments = defineTable(
  "roster_assignments",
  "id tenantId employeeId shiftId rosterDate status notes createdAt",
  { status: "scheduled" }
);
export const shiftChangeRequests = defineTable(
  "shift_change_requests",
  "id tenantId employeeId currentShiftId requestedShiftId effectiveDate reason status reviewedBy reviewedAt reviewNotes createdAt",
  { status: "pending" }
);
export const attendanceRecords = defineTable(
  "attendance_records",
  "id tenantId employeeId attendanceDate shiftId status firstIn lastOut breakMinutes workingHours isMissingPunch isEarlyDeparture source notes createdAt",
  {
    status: "present",
    breakMinutes: 60,
    workingHours: "0",
    isMissingPunch: false,
    isEarlyDeparture: false,
    source: "web_punch",
  }
);
export const attendanceRegularizations = defineTable(
  "attendance_regularizations",
  "id tenantId employeeId attendanceDate requestedIn requestedOut reason status reviewedBy reviewedAt reviewNotes createdAt",
  { status: "pending" }
);
export const biometricDevices = defineTable(
  "biometric_devices",
  "id tenantId branchId deviceName deviceIdentifier brand model integrationMode endpointUrl hasCredentials connectionStatus lastSyncAt mappedEmployeesCount createdAt",
  {
    integrationMode: "api",
    hasCredentials: false,
    connectionStatus: "pending_configuration",
    mappedEmployeesCount: 0,
  }
);
export const holidays = defineTable("holidays", "id tenantId branchId name holidayDate holidayType description createdAt", {
  holidayType: "public",
});
export const leaveTypes = defineTable(
  "leave_types",
  "id tenantId name code annualAllocation monthlyAccrual carryForwardLimit allowHalfDay isPaid requiresDocument description createdAt",
  {
    annualAllocation: "12",
    monthlyAccrual: "1",
    carryForwardLimit: "0",
    allowHalfDay: true,
    isPaid: true,
    requiresDocument: false,
  }
);
export const leaveBalances = defineTable(
  "leave_balances",
  "id tenantId employeeId leaveTypeId year allocated used pending carriedForward",
  { allocated: "0", used: "0", pending: "0", carriedForward: "0" }
);
export const leaveRequests = defineTable(
  "leave_requests",
  "id tenantId employeeId leaveTypeId startDate endDate totalDays isHalfDay halfDayPeriod reason documentName status approvalLevel reviewedBy reviewedAt reviewNotes createdAt",
  { isHalfDay: false, status: "pending", approvalLevel: 1 }
);
export const announcements = defineTable(
  "announcements",
  "id tenantId title content audienceType targetDepartmentId targetBranchId targetEmployeeIds scheduledFor expiresAt requiresAck createdBy createdAt",
  { audienceType: "organization", requiresAck: false }
);
export const announcementReads = defineTable(
  "announcement_reads",
  "id tenantId announcementId employeeId readAt acknowledgedAt"
);
export const notifications = defineTable(
  "notifications",
  "id tenantId userId title message category linkPath isRead createdAt",
  { category: "system", isRead: false }
);
export const auditLogs = defineTable(
  "audit_logs",
  "id tenantId actorUserId actorName action resourceType resourceId details ipAddress createdAt",
  { ipAddress: "127.0.0.1" }
);
export const faceConsentRecords = defineTable(
  "face_consent_records",
  "id tenantId employeeId consentGiven policyVersion consentedAt withdrawnAt createdAt",
  { consentGiven: false }
);
export const faceProfiles = defineTable(
  "face_profiles",
  "id tenantId employeeId encryptedTemplate templateIv templateAuthTag keyVersion modelVersion status enrolledAt enrolledBy revokedAt revokedBy revokeReason",
  { keyVersion: "v1", status: "active" }
);
export const faceVerificationAttempts = defineTable(
  "face_verification_attempts",
  "id tenantId employeeId action outcome matchScore livenessScore failureReason createdAt reviewedBy reviewedAt"
);
export const employeeFaceProfiles = defineTable(
  "employee_face_profiles",
  "id tenantId employeeId faceDescriptor referenceImageUrl enrolledAt updatedAt isActive",
  { isActive: true }
);
export const attendanceFaceLogs = defineTable(
  "attendance_face_logs",
  "id tenantId employeeId attendanceId actionType matchScore livenessPassed livenessChallenges deviceInfo ipAddress status failureReason createdAt",
  { livenessPassed: false, livenessChallenges: [] }
);
export const attendanceCameras = defineTable(
  "attendance_cameras",
  "id tenantId name cameraType onvifHost onvifPort rtspUrl username password branchId isActive createdAt",
  { cameraType: "ONVIF_RTSP", onvifPort: 80, isActive: true }
);

export const tables = [
  tenants,
  branches,
  departments,
  designations,
  roles,
  users,
  userSessions,
  loginHistory,
  employees,
  employeeDocuments,
  employmentHistory,
  shifts,
  rosterAssignments,
  shiftChangeRequests,
  attendanceRecords,
  attendanceRegularizations,
  biometricDevices,
  holidays,
  leaveTypes,
  leaveBalances,
  leaveRequests,
  announcements,
  announcementReads,
  notifications,
  auditLogs,
  faceConsentRecords,
  faceProfiles,
  faceVerificationAttempts,
  employeeFaceProfiles,
  attendanceFaceLogs,
  attendanceCameras,
] as const;
