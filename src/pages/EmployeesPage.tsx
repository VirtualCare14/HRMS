import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Filter,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  Upload,
  UserX,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { EmployeePhotoPicker } from "../components/employees/EmployeePhotoPicker.tsx";
import {
  EmployeeHierarchyCard,
  type HierarchyPayload,
} from "../components/organization/HierarchyExplorer.tsx";
import { DynamicOrgUnitSelect } from "../components/organization/DynamicOrgUnitSelect.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
  SectionTabs,
  StatusText,
  TableSkeleton,
  tableCardClass,
  tableClass,
  tableBodyClass,
  tableHeadRowClass,
  tableRowClass,
  panelHeaderClass,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from "../components/ui/Primitives.tsx";
import {
  TableRowCheckbox,
  TableSelectAllCheckbox,
  TableSelectionToolbar,
  exportRowsToCsv,
  getTableRowClass,
  useTableSelection,
} from "../components/ui/TableSelection.tsx";

interface EmployeeRow {
  id: number;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  departmentId: number | null;
  departmentName: string;
  branchId: number | null;
  branchName: string;
  designationId: number | null;
  designationTitle: string;
  reportingManagerId: number | null;
  reportingManagerName: string;
  employmentType: string;
  employmentStatus: string;
  dateOfJoining: string;
  orgUnitId?: number | null;
  orgPathText?: string | null;
}

export const EmployeesPage: React.FC<{
  selectedEmployeeId: number | null;
  onSelectEmployee: (id: number | null) => void;
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  initialIntent?: string | null;
  onConsumeIntent?: () => void;
}> = ({ selectedEmployeeId, onSelectEmployee, onNotify, initialIntent, onConsumeIntent }) => {
  const { user: authUser, apiFetch, hasPermission } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [meta, setMeta] = useState<any>({
    departments: [],
    branches: [],
    designations: [],
    managers: [],
  });
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [departmentId, setDepartmentId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("employeeCode");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    "STR-1021,Elena Rostova,elena.rostova@strata.demo,+14155550199,2026-11-01,full_time\nSTR-1022,Marcus Chen,marcus.chen@strata.demo,+14155550198,2026-11-05,contract"
  );
  const [form, setForm] = useState({
    employeeCode: "",
    fullName: "",
    email: "",
    phone: "",
    dob: "",
    gender: "Female",
    address: "",
    avatarUrl: "",
    dateOfJoining: new Date().toISOString().slice(0, 10),
    branchId: "",
    departmentId: "",
    organizationalUnitId: null as number | null,
    designationId: "",
    reportingManagerId: "",
    employmentType: "full_time",
    employmentStatus: "active",
  });
  const [createLogin, setCreateLogin] = useState(false);
  const [createRoleId, setCreateRoleId] = useState("");
  const [creatingEmployee, setCreatingEmployee] = useState(false);
  const [availableRoles, setAvailableRoles] = useState<Array<{ id: number; name: string; slug: string }>>([]);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [oneTimeCredentials, setOneTimeCredentials] = useState<{
    fullName: string;
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<"email" | "password" | "both" | null>(null);

  const [inlineMaster, setInlineMaster] = useState<null | "branch" | "department" | "designation">(null);
  const [inlineMasterSaving, setInlineMasterSaving] = useState(false);
  const [inlineMasterError, setInlineMasterError] = useState<string | null>(null);
  const [newBranch, setNewBranch] = useState({ name: "", code: "", city: "", country: "India" });
  const [newDepartment, setNewDepartment] = useState({ name: "", code: "" });
  const [newDesignation, setNewDesignation] = useState({ title: "", level: "L3" });

  const canProvisionAccess = hasPermission("employees", "create");
  const canCreateOrgMaster = hasPermission("organization", "create");

  const defaultEmployeeRoleId = React.useMemo(() => {
    const empRole = availableRoles.find((r) => r.slug === "employee");
    return empRole ? String(empRole.id) : "";
  }, [availableRoles]);

  const resetCreateForm = () => {
    setForm({
      employeeCode: "",
      fullName: "",
      email: "",
      phone: "",
      dob: "",
      gender: "Female",
      address: "",
      avatarUrl: "",
      dateOfJoining: new Date().toISOString().slice(0, 10),
      branchId: "",
      departmentId: "",
      organizationalUnitId: null,
      designationId: "",
      reportingManagerId: "",
      employmentType: "full_time",
      employmentStatus: "active",
    });
    setFormErrors({});
    setCreateLogin(false);
    setCreateRoleId(defaultEmployeeRoleId);
    setInlineMaster(null);
    setInlineMasterError(null);
    setNewBranch({ name: "", code: "", city: "", country: "India" });
    setNewDepartment({ name: "", code: "" });
    setNewDesignation({ title: "", level: "L3" });
  };

  const [detail, setDetail] = useState<any>(null);
  const [hierarchyData, setHierarchyData] = useState<HierarchyPayload | null>(null);
  const [detailTab, setDetailTab] = useState<
    "overview" | "personal" | "employment" | "attendance" | "leave" | "documents" | "history"
  >("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [docForm, setDocForm] = useState({ category: "employment", title: "", fileName: "" });

  const directorySelection = useTableSelection<number>(employees.map((e) => e.id));
  const detailAttRows = (detail?.attendance || []) as any[];
  const detailLeaveRows = (detail?.leaveRequests || []) as any[];
  const detailAttSelection = useTableSelection<number>(detailAttRows.map((a) => a.id));
  const detailLeaveSelection = useTableSelection<number>(detailLeaveRows.map((l) => l.id));

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(pagination.page),
        pageSize: String(pagination.pageSize),
        sortBy,
        sortDir,
      });
      if (search.trim()) qs.set("search", search.trim());
      if (departmentId) qs.set("departmentId", departmentId);
      if (branchId) qs.set("branchId", branchId);
      if (statusFilter !== "all") qs.set("status", statusFilter);

      const data = await apiFetch<any>(`/api/employees?${qs.toString()}`);
      setEmployees(data.employees);
      setPagination(data.pagination);
      setMeta(data.meta);
    } catch (err: any) {
      onNotify(err.message || "Failed to load employees", "err");
    } finally {
      setLoading(false);
    }
  }, [
    apiFetch,
    branchId,
    departmentId,
    onNotify,
    pagination.page,
    pagination.pageSize,
    search,
    sortBy,
    sortDir,
    statusFilter,
  ]);

  useEffect(() => {
    if (!selectedEmployeeId) {
      loadDirectory();
    }
  }, [loadDirectory, selectedEmployeeId]);

  useEffect(() => {
    if (!canProvisionAccess || !hasPermission("roles", "read")) return;
    let active = true;
    apiFetch<{ roles: Array<{ id: number; name: string; slug: string }> }>("/api/access/roles")
      .then((res) => {
        if (!active) return;
        const canAssignPrivileged =
          Boolean(authUser?.isPlatformAdmin) || authUser?.roleSlug === "org_owner";
        const privSlugs = new Set([
          "platform_super_admin",
          "org_owner",
          "super_admin",
          "org_admin",
          "hr_admin",
          "hr_executive",
        ]);
        const filtered = (res.roles || []).filter(
          (r) => r.slug !== "platform_super_admin" && (!privSlugs.has(r.slug) || canAssignPrivileged)
        );
        setAvailableRoles(filtered);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apiFetch, authUser?.isPlatformAdmin, authUser?.roleSlug, canProvisionAccess, hasPermission]);

  useEffect(() => {
    if (defaultEmployeeRoleId) {
      setCreateRoleId((prev) => prev || defaultEmployeeRoleId);
    }
  }, [defaultEmployeeRoleId]);

  useEffect(() => {
    if (initialIntent === "create-employee" && hasPermission("employees", "create")) {
      onSelectEmployee(null);
      resetCreateForm();
      setCreateOpen(true);
      onConsumeIntent?.();
    }
  }, [hasPermission, initialIntent, onConsumeIntent, onSelectEmployee]);

  const loadDetail = useCallback(
    async (id: number) => {
      try {
        const data = await apiFetch<any>(`/api/employees/${id}`);
        setDetail(data);
        setForm({
          employeeCode: data.employee.employeeCode,
          fullName: data.employee.fullName,
          email: data.employee.email,
          phone: data.employee.phone || "",
          dob: data.employee.dob || "",
          gender: data.employee.gender || "Prefer not to say",
          address: data.employee.address || "",
          avatarUrl: data.employee.avatarUrl || "",
          dateOfJoining: data.employee.dateOfJoining,
          branchId: data.employee.branchId ? String(data.employee.branchId) : "",
          departmentId: data.employee.departmentId ? String(data.employee.departmentId) : "",
          organizationalUnitId: data.employee.orgUnitId ?? null,
          designationId: data.employee.designationId ? String(data.employee.designationId) : "",
          reportingManagerId: data.employee.reportingManagerId
            ? String(data.employee.reportingManagerId)
            : "",
          employmentType: data.employee.employmentType,
          employmentStatus: data.employee.employmentStatus,
        });
      } catch (err: any) {
        onNotify(err.message || "Failed to load employee profile", "err");
        onSelectEmployee(null);
      }
    },
    [apiFetch, onNotify, onSelectEmployee]
  );

  useEffect(() => {
    if (selectedEmployeeId) {
      loadDetail(selectedEmployeeId);
      apiFetch<HierarchyPayload>("/api/organization/hierarchy")
        .then((res) => setHierarchyData(res))
        .catch(() => setHierarchyData(null));
    }
  }, [apiFetch, loadDetail, selectedEmployeeId]);

  const validateCreateForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (form.employeeCode.trim().length < 2) {
      errors.employeeCode = "Employee code must be at least 2 characters.";
    }
    if (form.fullName.trim().length < 2) {
      errors.fullName = "Full name must be at least 2 characters.";
    }
    const cleanEmail = form.email.trim();
    if (!cleanEmail) {
      errors.email = "Work email is required.";
    } else if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = "Please enter a valid work email address (max 254 characters).";
    }
    const cleanPhone = form.phone.trim();
    if (cleanPhone && !/^[+0-9()\-\s]{7,20}$/.test(cleanPhone)) {
      errors.phone = "Enter a valid phone number (7–20 digits/characters).";
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dateOfJoining)) {
      errors.dateOfJoining = "Please select a valid joining date.";
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreateInlineMaster = async (type: "branch" | "department" | "designation") => {
    if (inlineMasterSaving) return;
    setInlineMasterError(null);
    setInlineMasterSaving(true);
    try {
      if (type === "branch") {
        const name = newBranch.name.trim();
        if (name.length < 2) {
          setInlineMasterError("Branch name must be at least 2 characters.");
          return;
        }
        const autoCode = (
          newBranch.code.trim() ||
          name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6) ||
          "BR"
        ).toUpperCase();
        const city = newBranch.city.trim() || "HQ";
        const country = newBranch.country.trim() || "India";
        const res = await apiFetch<{ branch: any }>("/api/organization/branches", {
          method: "POST",
          body: JSON.stringify({ name, code: autoCode, city, country }),
        });
        setMeta((prev: any) => ({ ...prev, branches: [...(prev.branches || []), res.branch] }));
        setForm((prev) => ({ ...prev, branchId: String(res.branch.id) }));
        setNewBranch({ name: "", code: "", city: "", country: "India" });
        setInlineMaster(null);
        onNotify(`Branch "${res.branch.name}" added and selected`);
      } else if (type === "department") {
        const name = newDepartment.name.trim();
        if (name.length < 2) {
          setInlineMasterError("Department name must be at least 2 characters.");
          return;
        }
        const autoCode = (
          newDepartment.code.trim() ||
          name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6) ||
          "DEPT"
        ).toUpperCase();
        const res = await apiFetch<{ department: any }>("/api/organization/departments", {
          method: "POST",
          body: JSON.stringify({
            name,
            code: autoCode,
            branchId: form.branchId ? Number(form.branchId) : null,
          }),
        });
        setMeta((prev: any) => ({ ...prev, departments: [...(prev.departments || []), res.department] }));
        setForm((prev) => ({ ...prev, departmentId: String(res.department.id) }));
        setNewDepartment({ name: "", code: "" });
        setInlineMaster(null);
        onNotify(`Department "${res.department.name}" added and selected`);
      } else {
        const title = newDesignation.title.trim();
        if (title.length < 2) {
          setInlineMasterError("Designation title must be at least 2 characters.");
          return;
        }
        const res = await apiFetch<{ designation: any }>("/api/organization/designations", {
          method: "POST",
          body: JSON.stringify({
            title,
            level: newDesignation.level.trim() || "L3",
            departmentId: form.departmentId ? Number(form.departmentId) : null,
          }),
        });
        setMeta((prev: any) => ({ ...prev, designations: [...(prev.designations || []), res.designation] }));
        setForm((prev) => ({ ...prev, designationId: String(res.designation.id) }));
        setNewDesignation({ title: "", level: "L3" });
        setInlineMaster(null);
        onNotify(`Designation "${res.designation.title}" added and selected`);
      }
    } catch (err: any) {
      setInlineMasterError(err.message || `Failed to create ${type}`);
    } finally {
      setInlineMasterSaving(false);
    }
  };

  const handleCopyCredential = async (field: "email" | "password" | "both", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      onNotify("Failed to copy to clipboard", "err");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingEmployee) return;
    if (!validateCreateForm()) return;

    setCreatingEmployee(true);
    try {
      const data = await apiFetch<any>("/api/employees", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          employeeCode: form.employeeCode.trim().toUpperCase(),
          fullName: form.fullName.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim(),
          avatarUrl: form.avatarUrl.trim() || null,
          branchId: form.branchId ? Number(form.branchId) : null,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          organizationalUnitId: form.organizationalUnitId ?? null,
          designationId: form.designationId ? Number(form.designationId) : null,
          reportingManagerId: form.reportingManagerId ? Number(form.reportingManagerId) : null,
          ...(createLogin
            ? {
                createLogin: true,
                ...(createRoleId ? { roleId: Number(createRoleId) } : {}),
              }
            : {}),
        }),
      });
      if (data.temporaryPassword) {
        setOneTimeCredentials({
          fullName: data.employee?.fullName || form.fullName.trim(),
          email: data.user?.email || form.email.trim().toLowerCase(),
          temporaryPassword: data.temporaryPassword,
        });
        onNotify("Employee added and login account provisioned");
      } else {
        onNotify("Employee added and leave balances initialized");
      }
      setCreateOpen(false);
      resetCreateForm();
      loadDirectory();
    } catch (err: any) {
      onNotify(err.message || "Failed to create employee", "err");
    } finally {
      setCreatingEmployee(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployeeId) return;
    try {
      await apiFetch(`/api/employees/${selectedEmployeeId}`, {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          avatarUrl: form.avatarUrl.trim() || null,
          branchId: form.branchId ? Number(form.branchId) : null,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          organizationalUnitId: form.organizationalUnitId ?? null,
          designationId: form.designationId ? Number(form.designationId) : null,
          reportingManagerId: form.reportingManagerId ? Number(form.reportingManagerId) : null,
        }),
      });
      onNotify("Employee profile & lifecycle history updated");
      setEditOpen(false);
      loadDetail(selectedEmployeeId);
    } catch (err: any) {
      onNotify(err.message || "Failed to update employee", "err");
    }
  };

  const handleBulkStatus = async (status: "active" | "probation" | "on_leave" | "inactive") => {
    if (directorySelection.selectedCount === 0) return;
    try {
      await apiFetch("/api/employees/bulk-status", {
        method: "POST",
        body: JSON.stringify({
          employeeIds: directorySelection.selectedIds,
          employmentStatus: status,
        }),
      });
      onNotify(
        `Updated ${directorySelection.selectedCount} employee(s) to ${status.replace("_", " ")}`
      );
      directorySelection.clearSelection();
      loadDirectory();
    } catch (err: any) {
      onNotify(err.message || "Bulk update failed", "err");
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const rows = csvText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [employeeCode, fullName, email, phone, dateOfJoining, employmentType] = line
            .split(",")
            .map((c) => c.trim());
          return { employeeCode, fullName, email, phone, dateOfJoining, employmentType };
        });
      const res = await apiFetch<{ importedCount: number }>("/api/employees/bulk-import", {
        method: "POST",
        body: JSON.stringify({ rows }),
      });
      onNotify(`Imported ${res.importedCount} new employee(s)`);
      setImportOpen(false);
      loadDirectory();
    } catch (err: any) {
      onNotify(err.message || "CSV import failed", "err");
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await apiFetch<string>("/api/employees/export");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "employees-directory.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onNotify(err.message || "Export failed", "err");
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployeeId) return;
    try {
      await apiFetch(`/api/employees/${selectedEmployeeId}/documents`, {
        method: "POST",
        body: JSON.stringify(docForm),
      });
      onNotify("Document attached to employee profile");
      setDocForm({ category: "employment", title: "", fileName: "" });
      loadDetail(selectedEmployeeId);
    } catch (err: any) {
      onNotify(err.message || "Document upload failed", "err");
    }
  };

  // DETAIL VIEW
  if (selectedEmployeeId && detail) {
    const emp = detail.employee;
    return (
      <div className="space-y-5">
        {/* Clean Employee Profile Header */}
        <div className="bg-surface border border-border-subtle rounded-xl px-5 py-5 sm:px-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectEmployee(null)}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-surface border border-border-subtle text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors shrink-0"
              aria-label="Back to employees"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Avatar src={emp.avatarUrl} name={emp.fullName} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-bold text-ink truncate">{emp.fullName}</h1>
                <StatusText status={emp.employmentStatus} />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-muted mt-1">
                <span>{emp.designationTitle || "Team Member"}</span>
                <span aria-hidden="true">·</span>
                <span>{emp.departmentName || "Unassigned"}</span>
                <span aria-hidden="true">·</span>
                <span>{emp.branchName || "Main Branch"}</span>
              </div>
            </div>
          </div>

          {hasPermission("employees", "update") && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary-hover rounded-lg inline-flex items-center gap-2 whitespace-nowrap min-h-[40px]"
            >
              Edit / Transfer Employee
            </button>
          )}
        </div>

        <SectionTabs
          tabs={[
            { key: "overview", label: "Overview" },
            { key: "personal", label: "Personal Information" },
            { key: "employment", label: "Employment" },
            { key: "attendance", label: "Attendance", count: detail.attendance.length },
            { key: "leave", label: "Leave", count: detail.leaveRequests.length },
            { key: "documents", label: "Documents", count: detail.documents.length },
            { key: "history", label: "Activity History", count: detail.history.length },
          ]}
          activeKey={detailTab}
          onChange={(k) => setDetailTab(k as any)}
        />

        {detailTab === "overview" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <h2 className="text-sm font-semibold text-ink">Core Profile</h2>
                <div className="divide-y divide-stone-100">
                  <div className="flex justify-between py-2">
                    <span className="text-ink-muted inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400" /> Work Email
                    </span>
                    <span className="text-ink font-mono">{emp.email}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-ink-muted inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> Phone
                    </span>
                    <span className="text-ink font-mono">{emp.phone || "—"}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-ink-muted">Reporting Manager</span>
                    <span className="text-ink font-medium">
                      {emp.reportingManager?.fullName || "Executive"}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-ink-muted">Date of Joining</span>
                    <span className="text-ink font-mono tabular-nums">{emp.dateOfJoining}</span>
                  </div>
                </div>
              </div>

              <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <h2 className="text-sm font-semibold text-ink">Leave Balances</h2>
                <div className="divide-y divide-stone-100">
                  {detail.leaveBalances.map((b: any) => {
                    const avail =
                      Number(b.allocated) +
                      Number(b.carriedForward) -
                      Number(b.used) -
                      Number(b.pending);
                    return (
                      <div key={b.id} className="flex justify-between items-center py-2">
                        <span className="text-ink-muted">{b.leaveTypeName}</span>
                        <span className="font-semibold text-ink tabular-nums">
                          {avail.toFixed(1)}{" "}
                          <span className="text-slate-400 font-normal">/ {b.allocated} d</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <h2 className="text-sm font-semibold text-ink">Recent Attendance</h2>
                <div className="divide-y divide-stone-100">
                  {detail.attendance.slice(0, 5).map((a: any) => (
                    <div key={a.id} className="flex items-center justify-between py-2">
                      <span className="font-mono text-ink-muted tabular-nums">{a.attendanceDate}</span>
                      <StatusText status={a.status} />
                      <span className="font-mono text-ink font-medium tabular-nums">
                        {a.workingHours}h
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {hierarchyData && (() => {
              const hierarchyEmp = hierarchyData.allEmployees.find((e) => e.id === emp.id);
              if (!hierarchyEmp) return null;
              return (
                <EmployeeHierarchyCard
                  employee={hierarchyEmp}
                  allEmployees={hierarchyData.allEmployees}
                  organizationName={hierarchyData.organization.name}
                  isCurrentUser={authUser?.employeeId === emp.id}
                  onSelectEmployee={(target) => onSelectEmployee(target.id)}
                />
              );
            })()}
          </div>
        )}

        {detailTab === "personal" && (
          <div className="bg-surface border border-border-subtle rounded-xl p-6 grid grid-cols-1 md:grid-cols-2 gap-5 text-xs max-w-3xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <p className="text-ink-muted">Full Name</p>
              <p className="mt-1 font-semibold text-ink">{emp.fullName}</p>
            </div>
            <div>
              <p className="text-ink-muted">Date of Birth</p>
              <p className="mt-1 font-mono text-ink">{emp.dob || "Not provided"}</p>
            </div>
            <div>
              <p className="text-ink-muted">Gender</p>
              <p className="mt-1 font-medium text-ink">{emp.gender || "Not specified"}</p>
            </div>
            <div>
              <p className="text-ink-muted">Contact Number</p>
              <p className="mt-1 font-mono text-ink">{emp.phone || "—"}</p>
            </div>
            <div className="md:col-span-2 pt-3 border-t border-border-subtle">
              <p className="text-ink-muted">Residential Address</p>
              <p className="mt-1 font-medium text-ink">{emp.address || "Not provided"}</p>
            </div>
          </div>
        )}

        {detailTab === "employment" && (
          <div className="bg-surface border border-border-subtle rounded-xl p-6 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div>
              <p className="text-ink-muted">Employee ID</p>
              <p className="mt-1 font-mono font-semibold text-ink">{emp.employeeCode}</p>
            </div>
            <div>
              <p className="text-ink-muted">Department</p>
              <p className="mt-1 font-semibold text-ink">{emp.departmentName || "—"}</p>
            </div>
            <div>
              <p className="text-ink-muted">Designation</p>
              <p className="mt-1 font-semibold text-ink">{emp.designationTitle || "—"}</p>
            </div>
            <div>
              <p className="text-ink-muted">Branch / Location</p>
              <p className="mt-1 font-medium text-ink">{emp.branchName || "—"}</p>
            </div>
            <div>
              <p className="text-ink-muted">Employment Type</p>
              <p className="mt-1 font-medium text-ink capitalize">
                {emp.employmentType.replace("_", " ")}
              </p>
            </div>
            <div>
              <p className="text-ink-muted">Probation / Confirmation</p>
              <p className="mt-1 font-mono text-ink">
                {emp.confirmationDate
                  ? `Confirmed ${emp.confirmationDate}`
                  : emp.probationEndDate
                    ? `Ends ${emp.probationEndDate}`
                    : "Standard"}
              </p>
            </div>
          </div>
        )}

        {detailTab === "attendance" && (
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">Attendance Logs</h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {detail.attendance.length} records
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={detailAttSelection.selectedCount}
              totalCount={detailAttRows.length}
              onSelectAll={detailAttSelection.selectAll}
              onClear={detailAttSelection.clearSelection}
              actions={[
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "primary",
                  onClick: () => {
                    const selected = detailAttRows.filter((a) => detailAttSelection.isSelected(a.id));
                    exportRowsToCsv(
                      `${emp.employeeCode}-attendance-selected.csv`,
                      ["Date", "Status", "First In", "Last Out", "Working Hours", "Source"],
                      selected.map((a) => [
                        a.attendanceDate,
                        a.status,
                        a.firstIn || "",
                        a.lastOut || "",
                        a.workingHours,
                        a.source,
                      ])
                    );
                    onNotify(`Exported ${selected.length} attendance log(s)`);
                  },
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 px-4 w-10">
                      <TableSelectAllCheckbox
                        checked={detailAttSelection.allSelected}
                        indeterminate={detailAttSelection.someSelected}
                        onChange={detailAttSelection.toggleAll}
                        ariaLabel="Select all attendance logs"
                      />
                    </th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">First In</th>
                    <th className="py-3.5 px-4">Last Out</th>
                    <th className="py-3.5 px-4 text-right">Working Hours</th>
                    <th className="py-3.5 px-5">Source</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {detail.attendance.map((a: any) => {
                    const selected = detailAttSelection.isSelected(a.id);
                    return (
                      <tr key={a.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 px-4">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => detailAttSelection.toggleRow(a.id)}
                            ariaLabel={`Select log ${a.attendanceDate}`}
                          />
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-ink">
                          {a.attendanceDate}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText status={a.status} />
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                          {a.firstIn || "—"}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                          {a.lastOut || "—"}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                          {a.workingHours}h
                        </td>
                        <td className="py-3.5 px-5 text-ink-muted capitalize">
                          {a.source.replace("_", " ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {detailTab === "leave" && (
          <div className={tableCardClass}>
            <div className={panelHeaderClass}>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">Leave History</h2>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {detail.leaveRequests.length} requests
              </span>
            </div>
            <TableSelectionToolbar
              selectedCount={detailLeaveSelection.selectedCount}
              totalCount={detailLeaveRows.length}
              onSelectAll={detailLeaveSelection.selectAll}
              onClear={detailLeaveSelection.clearSelection}
              actions={[
                {
                  label: "Export CSV",
                  icon: Download,
                  tone: "primary",
                  onClick: () => {
                    const selected = detailLeaveRows.filter((l) =>
                      detailLeaveSelection.isSelected(l.id)
                    );
                    exportRowsToCsv(
                      `${emp.employeeCode}-leave-selected.csv`,
                      ["Leave Type", "Start Date", "End Date", "Days", "Reason", "Status"],
                      selected.map((l) => [
                        l.leaveTypeName,
                        l.startDate,
                        l.endDate,
                        l.totalDays,
                        l.reason,
                        l.status,
                      ])
                    );
                    onNotify(`Exported ${selected.length} leave record(s)`);
                  },
                },
              ]}
            />
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3.5 px-4 w-10">
                      <TableSelectAllCheckbox
                        checked={detailLeaveSelection.allSelected}
                        indeterminate={detailLeaveSelection.someSelected}
                        onChange={detailLeaveSelection.toggleAll}
                        ariaLabel="Select all leave history rows"
                      />
                    </th>
                    <th className="py-3.5 px-4">Leave Type</th>
                    <th className="py-3.5 px-4">Dates</th>
                    <th className="py-3.5 px-4 text-right">Days</th>
                    <th className="py-3.5 px-4">Reason</th>
                    <th className="py-3.5 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {detail.leaveRequests.map((l: any) => {
                    const selected = detailLeaveSelection.isSelected(l.id);
                    return (
                      <tr key={l.id} className={getTableRowClass(selected)}>
                        <td className="py-3.5 px-4">
                          <TableRowCheckbox
                            checked={selected}
                            onChange={() => detailLeaveSelection.toggleRow(l.id)}
                            ariaLabel={`Select ${l.leaveTypeName} ${l.startDate}`}
                          />
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-ink">{l.leaveTypeName}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-ink-muted">
                          {l.startDate} → {l.endDate}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-ink">
                          {l.totalDays}
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">{l.reason}</td>
                        <td className="py-3.5 px-5">
                          <StatusText status={l.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {detailTab === "documents" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 bg-surface border border-border-subtle rounded-2xl divide-y divide-stone-100 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
              {detail.documents.length === 0 ? (
                <div className="p-8 text-center text-xs text-ink-muted">
                  No employee documents attached yet.
                </div>
              ) : (
                detail.documents.map((doc: any) => (
                  <div
                    key={doc.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs hover:bg-indigo-50/35 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200/80 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{doc.title}</p>
                        <p className="text-[11px] text-ink-muted capitalize">
                          {doc.category} · {doc.fileName} · {doc.fileSize}
                        </p>
                      </div>
                    </div>
                    <StatusText status={doc.verified ? "verified" : "pending"} />
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={handleUploadDoc}
              className="lg:col-span-4 bg-surface border border-border-subtle rounded-xl p-5 space-y-3 h-fit shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <h3 className="text-sm font-semibold text-ink">Attach Document</h3>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Category</label>
                <select
                  value={docForm.category}
                  onChange={(e) => setDocForm({ ...docForm, category: e.target.value })}
                  className={inputClass}
                >
                  <option value="identity">Identity Document</option>
                  <option value="educational">Educational Certificate</option>
                  <option value="experience">Experience Letter</option>
                  <option value="employment">Employment Contract</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Document Title</label>
                <input
                  type="text"
                  required
                  value={docForm.title}
                  onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                  placeholder="NDA & IP Agreement"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  File Reference Name
                </label>
                <input
                  type="text"
                  required
                  value={docForm.fileName}
                  onChange={(e) => setDocForm({ ...docForm, fileName: e.target.value })}
                  placeholder="signed_nda_2026.pdf"
                  className={inputClass}
                />
              </div>
              <button type="submit" className={`${primaryBtnClass} w-full justify-center`}>
                Upload Document Record
              </button>
            </form>
          </div>
        )}

        {detailTab === "history" && (
          <div className="bg-surface border border-border-subtle rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            {detail.history.length === 0 ? (
              <div className="py-6 text-center text-xs text-ink-muted">
                No lifecycle changes recorded yet.
              </div>
            ) : (
              <div className="relative pl-5 border-l border-border-subtle space-y-5">
                {detail.history.map((h: any) => (
                  <div key={h.id} className="relative flex items-start justify-between gap-4 text-xs">
                    <span className="absolute -left-[25px] top-1 w-2.5 h-2.5 rounded-full bg-primary ring-4 ring-surface" />
                    <div>
                      <p className="font-semibold text-ink capitalize">
                        {h.eventType.replace("_", " ")}
                      </p>
                      <p className="text-ink-muted mt-0.5">{h.description}</p>
                      {h.previousValue && h.newValue && (
                        <p className="text-[11px] text-ink-muted mt-1 font-mono">
                          {h.previousValue} → {h.newValue}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-ink-muted tabular-nums shrink-0">
                      {h.effectiveDate}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Edit / Transfer Drawer */}
        <Drawer
          open={editOpen}
          onClose={() => setEditOpen(false)}
          title="Update Employment & Lifecycle"
          subtitle="Changes to department, branch, manager, or status are tracked in Activity History"
        >
          <form onSubmit={handleUpdate} className="space-y-4">
            <EmployeePhotoPicker
              name={form.fullName}
              value={form.avatarUrl}
              onChange={(avatarUrl) => setForm({ ...form, avatarUrl })}
              onError={(msg) => onNotify(msg, "err")}
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={form.employmentStatus}
                  onChange={(e) => setForm({ ...form, employmentStatus: e.target.value })}
                  className={inputClass}
                >
                  <option value="active">Active</option>
                  <option value="probation">Probation</option>
                  <option value="on_leave">On Leave</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch</label>
                <select
                  value={form.branchId}
                  onChange={(e) =>
                    setForm({ ...form, branchId: e.target.value, departmentId: "", designationId: "" })
                  }
                  className={inputClass}
                >
                  <option value="">Select branch</option>
                  {meta.branches.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                <select
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value, designationId: "" })}
                  className={inputClass}
                >
                  <option value="">Select department</option>
                  {meta.departments
                    .filter((d: any) => !form.branchId || d.branchId === null || String(d.branchId) === form.branchId)
                    .map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Designation</label>
                <select
                  value={form.designationId}
                  onChange={(e) => setForm({ ...form, designationId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Select designation</option>
                  {meta.designations
                    .filter((d: any) => !form.departmentId || d.departmentId === null || String(d.departmentId) === form.departmentId)
                    .map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reporting Manager
                </label>
                <select
                  value={form.reportingManagerId}
                  onChange={(e) => setForm({ ...form, reportingManagerId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">None / Executive</option>
                  {meta.managers
                    .filter((m: any) => m.id !== selectedEmployeeId)
                    .map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <DynamicOrgUnitSelect
              labelPrefix="Organizational Unit (Dynamic Hierarchy)"
              value={form.organizationalUnitId}
              onChange={(unitId) => setForm((prev) => ({ ...prev, organizationalUnitId: unitId }))}
            />
            <div className="pt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setEditOpen(false)} className={secondaryBtnClass}>
                Cancel
              </button>
              <button type="submit" className={primaryBtnClass}>
                Save Changes
              </button>
            </div>
          </form>
        </Drawer>
      </div>
    );
  }

  // Clean Employees List Header
  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border-subtle rounded-xl px-5 py-5 sm:px-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Employees</h1>
          <p className="mt-1 text-sm text-ink-muted tabular-nums">
            {pagination.total} {pagination.total === 1 ? "person" : "people"} across{" "}
            {meta.departments.length} department{meta.departments.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {hasPermission("employees", "export") && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-4 py-2 text-sm font-medium text-ink bg-surface border border-border-subtle hover:bg-surface-subtle rounded-lg inline-flex items-center gap-2 whitespace-nowrap min-h-[40px]"
            >
              <Download className="w-4 h-4 text-ink-muted" aria-hidden="true" />
              Download CSV
            </button>
          )}
          {hasPermission("employees", "create") && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="px-3.5 py-2 text-xs font-medium text-ink bg-white border border-orange-200 hover:bg-orange-50 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs"
              >
                <Upload className="w-3.5 h-3.5 text-orange-600" />
                Bulk Import
              </button>
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
                className="btn-shine px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-orange-600 to-amber-600 hover:brightness-110 rounded-xl shadow-[0_6px_16px_-4px_rgba(234,88,12,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] hover:-translate-y-0.5 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Employee
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search & Collapsible Filter Bar */}
      <div className="bg-surface border border-border-subtle rounded-2xl p-3.5 space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              placeholder="Search name, code, or email..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-canvas border border-border-subtle rounded-lg text-ink placeholder:text-slate-400 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className={`px-3 py-1.5 text-xs font-medium border rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${showFilters
                ? "border-primary text-white bg-primary"
                : "border-border-subtle text-ink hover:bg-surface-subtle"
                }`}
            >
              <Filter className="w-3.5 h-3.5" />
              Filters
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="pt-2.5 border-t border-stone-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              className={inputClass}
            >
              <option value="">All Departments</option>
              {meta.departments.map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              className={inputClass}
            >
              <option value="">All Branches</option>
              {meta.branches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              className={inputClass}
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="probation">Probation</option>
              <option value="on_leave">On Leave</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        )}
      </div>

      {/* Directory Table */}
      {loading ? (
        <TableSkeleton rows={8} cols={6} />
      ) : employees.length === 0 ? (
        <EmptyState
          title="No matching employees"
          description="Try adjusting your search query or filters, or add a new employee to this workspace."
          actionLabel={hasPermission("employees", "create") ? "Add Employee" : undefined}
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className={tableCardClass}>
          <div className={panelHeaderClass}>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                Workforce Directory
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Click any row to open full employment, attendance & leave records
              </p>
            </div>
            <span className="text-xs font-medium text-ink-muted tabular-nums whitespace-nowrap">
              {pagination.total} matching employees
            </span>
          </div>
          <TableSelectionToolbar
            selectedCount={directorySelection.selectedCount}
            totalCount={employees.length}
            onSelectAll={directorySelection.selectAll}
            onClear={directorySelection.clearSelection}
            statusControl={
              hasPermission("employees", "update")
                ? {
                  placeholder: "Update Status...",
                  options: [
                    { value: "active", label: "Mark Active" },
                    { value: "probation", label: "Mark Probation" },
                    { value: "on_leave", label: "Mark On Leave" },
                    { value: "inactive", label: "Mark Inactive" },
                  ],
                  onChange: (val) =>
                    handleBulkStatus(val as "active" | "probation" | "on_leave" | "inactive"),
                }
                : undefined
            }
            actions={[
              ...(hasPermission("employees", "update")
                ? [
                  {
                    label: "Activate",
                    icon: CheckCircle2,
                    tone: "emerald" as const,
                    onClick: () => handleBulkStatus("active"),
                  },
                  {
                    label: "Deactivate",
                    icon: UserX,
                    tone: "rose" as const,
                    onClick: () => handleBulkStatus("inactive"),
                  },
                ]
                : []),
              {
                label: "Export CSV",
                icon: Download,
                tone: "neutral",
                onClick: () => {
                  const selected = employees.filter((e) => directorySelection.isSelected(e.id));
                  exportRowsToCsv(
                    "employees-selected.csv",
                    ["Code", "Full Name", "Email", "Department", "Designation", "Branch", "Joined", "Status"],
                    selected.map((e) => [
                      e.employeeCode,
                      e.fullName,
                      e.email,
                      e.departmentName,
                      e.designationTitle,
                      e.branchName,
                      e.dateOfJoining,
                      e.employmentStatus,
                    ])
                  );
                  onNotify(`Exported ${selected.length} employee record(s)`);
                },
              },
            ]}
          />
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3.5 px-4 w-10">
                    <TableSelectAllCheckbox
                      checked={directorySelection.allSelected}
                      indeterminate={directorySelection.someSelected}
                      onChange={directorySelection.toggleAll}
                      ariaLabel="Select all employees"
                    />
                  </th>
                  <th className="py-3.5 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy("fullName");
                        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                      }}
                      className="inline-flex items-center gap-1 hover:text-primary transition-colors"
                    >
                      Employee <ArrowUpDown className="w-3.5 h-3.5" />
                    </button>
                  </th>
                  <th className="py-3.5 px-4">Department & Role</th>
                  <th className="py-3.5 px-4">Branch</th>
                  <th className="py-3.5 px-4">Manager</th>
                  <th className="py-3.5 px-4">Joined</th>
                  <th className="py-3.5 px-5">Status</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {employees.map((emp) => {
                  const selected = directorySelection.isSelected(emp.id);
                  return (
                    <tr
                      key={emp.id}
                      className={`${getTableRowClass(selected)} cursor-pointer`}
                      onClick={() => onSelectEmployee(emp.id)}
                    >
                      <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                        <TableRowCheckbox
                          checked={selected}
                          onChange={() => directorySelection.toggleRow(emp.id)}
                          ariaLabel={`Select ${emp.fullName}`}
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                          <div>
                            <p className="font-semibold text-ink">{emp.fullName}</p>
                            <p className="text-xs text-ink-muted font-mono">
                              {emp.employeeCode} · {emp.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-ink">{emp.designationTitle}</p>
                        <p className="text-xs text-ink-muted">
                          {emp.orgPathText || emp.departmentName}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">{emp.branchName}</td>
                      <td className="py-3.5 px-4 text-ink-muted">{emp.reportingManagerName}</td>
                      <td className="py-3.5 px-4 font-mono text-ink-muted tabular-nums">
                        {emp.dateOfJoining}
                      </td>
                      <td className="py-3.5 px-5">
                        <StatusText status={emp.employmentStatus} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-4 py-3 border-t border-border-subtle bg-canvas flex items-center justify-between text-xs text-ink-muted">
            <span className="tabular-nums">
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPagination((p) => ({ ...p, page: p.page - 1 }))}
                className="p-1.5 rounded-lg bg-surface border border-border-subtle disabled:opacity-40 hover:bg-surface-subtle transition-colors"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPagination((p) => ({ ...p, page: p.page + 1 }))}
                className="p-1.5 rounded-lg bg-surface border border-border-subtle disabled:opacity-40 hover:bg-surface-subtle transition-colors"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Employee Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => {
          if (!creatingEmployee) setCreateOpen(false);
        }}
        title="Add New Employee"
        subtitle="Creates employee profile, leave balances, and optional workspace login"
      >
        <form onSubmit={handleCreate} noValidate className="space-y-5">
          {/* Section 1: Basic Information */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-200 pb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-orange-700">
                Basic Information
              </h3>
              <span className="text-[11px] text-ink-muted">* Required</span>
            </div>

            <EmployeePhotoPicker
              name={form.fullName}
              value={form.avatarUrl}
              onChange={(avatarUrl) => setForm({ ...form, avatarUrl })}
              onError={(msg) => onNotify(msg, "err")}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee Code <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.employeeCode}
                  onChange={(e) => {
                    setForm({ ...form, employeeCode: e.target.value.toUpperCase() });
                    if (formErrors.employeeCode) setFormErrors({ ...formErrors, employeeCode: "" });
                  }}
                  placeholder="STR-1015"
                  className={`${inputClass} font-mono`}
                />
                {formErrors.employeeCode && (
                  <p className="mt-1 text-[11px] text-rose-600">{formErrors.employeeCode}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => {
                    setForm({ ...form, fullName: e.target.value });
                    if (formErrors.fullName) setFormErrors({ ...formErrors, fullName: "" });
                  }}
                  placeholder="Priya Nair"
                  className={inputClass}
                />
                {formErrors.fullName && (
                  <p className="mt-1 text-[11px] text-rose-600">{formErrors.fullName}</p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Work Email <span className="text-rose-500">*</span>
              </label>
              <input
                type="email"
                required
                maxLength={254}
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  if (formErrors.email) setFormErrors({ ...formErrors, email: "" });
                }}
                placeholder="priya@orangevirtualconnect.com"
                className={`${inputClass} w-full`}
              />
              {formErrors.email && (
                <p className="mt-1 text-[11px] text-rose-600">{formErrors.email}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phone <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => {
                  setForm({ ...form, phone: e.target.value });
                  if (formErrors.phone) setFormErrors({ ...formErrors, phone: "" });
                }}
                placeholder="+91 98765 43210"
                className={`${inputClass} w-full`}
              />
              {formErrors.phone && (
                <p className="mt-1 text-[11px] text-rose-600">{formErrors.phone}</p>
              )}
            </div>
          </div>

          {/* Section 2: Employment Details */}
          <div className="space-y-3">
            <div className="border-b border-stone-200 pb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-orange-700">
                Employment Details
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Date of Joining <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={form.dateOfJoining}
                  onChange={(e) => {
                    setForm({ ...form, dateOfJoining: e.target.value });
                    if (formErrors.dateOfJoining) setFormErrors({ ...formErrors, dateOfJoining: "" });
                  }}
                  className={inputClass}
                />
                {formErrors.dateOfJoining && (
                  <p className="mt-1 text-[11px] text-rose-600">{formErrors.dateOfJoining}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reporting Manager <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
                </label>
                <select
                  value={form.reportingManagerId}
                  onChange={(e) => setForm({ ...form, reportingManagerId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">None</option>
                  {meta.managers.map((m: any) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Branch <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
                </label>
                <select
                  value={form.branchId}
                  onChange={(e) => {
                    if (e.target.value === "__add_new__") {
                      setInlineMaster("branch");
                      setInlineMasterError(null);
                      return;
                    }
                    setForm({ ...form, branchId: e.target.value, departmentId: "", designationId: "" });
                  }}
                  className={inputClass}
                >
                  <option value="">Select branch</option>
                  {meta.branches.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                  {canCreateOrgMaster && <option value="__add_new__">+ Add New Branch</option>}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
                </label>
                <select
                  value={form.departmentId}
                  onChange={(e) => {
                    if (e.target.value === "__add_new__") {
                      setInlineMaster("department");
                      setInlineMasterError(null);
                      return;
                    }
                    setForm({ ...form, departmentId: e.target.value, designationId: "" });
                  }}
                  className={inputClass}
                >
                  <option value="">Select department</option>
                  {meta.departments
                    .filter((d: any) => !form.branchId || d.branchId === null || String(d.branchId) === form.branchId)
                    .map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  {canCreateOrgMaster && <option value="__add_new__">+ Add New Department</option>}
                </select>
              </div>
            </div>

            {inlineMaster === "branch" && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-orange-900">New Branch</span>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineMaster(null);
                      setInlineMasterError(null);
                    }}
                    className="text-xs text-slate-500 hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Branch name *"
                    value={newBranch.name}
                    onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="text"
                    placeholder="Code (auto if blank)"
                    value={newBranch.code}
                    onChange={(e) => setNewBranch({ ...newBranch, code: e.target.value.toUpperCase() })}
                    className={`${inputClass} font-mono`}
                  />
                  <input
                    type="text"
                    placeholder="City (default: HQ)"
                    value={newBranch.city}
                    onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="text"
                    placeholder="Country (default: India)"
                    value={newBranch.country}
                    onChange={(e) => setNewBranch({ ...newBranch, country: e.target.value })}
                    className={inputClass}
                  />
                </div>
                {inlineMasterError && <p className="text-[11px] text-rose-600">{inlineMasterError}</p>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={inlineMasterSaving}
                    onClick={() => handleCreateInlineMaster("branch")}
                    className={primaryBtnClass}
                  >
                    {inlineMasterSaving ? "Saving..." : "Save Branch"}
                  </button>
                </div>
              </div>
            )}

            {inlineMaster === "department" && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-orange-900">New Department</span>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineMaster(null);
                      setInlineMasterError(null);
                    }}
                    className="text-xs text-slate-500 hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Department name *"
                    value={newDepartment.name}
                    onChange={(e) => setNewDepartment({ ...newDepartment, name: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="text"
                    placeholder="Code (auto if blank)"
                    value={newDepartment.code}
                    onChange={(e) => setNewDepartment({ ...newDepartment, code: e.target.value.toUpperCase() })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                {inlineMasterError && <p className="text-[11px] text-rose-600">{inlineMasterError}</p>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={inlineMasterSaving}
                    onClick={() => handleCreateInlineMaster("department")}
                    className={primaryBtnClass}
                  >
                    {inlineMasterSaving ? "Saving..." : "Save Department"}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Designation <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
              </label>
              <select
                value={form.designationId}
                onChange={(e) => {
                  if (e.target.value === "__add_new__") {
                    setInlineMaster("designation");
                    setInlineMasterError(null);
                    return;
                  }
                  setForm({ ...form, designationId: e.target.value });
                }}
                className={inputClass}
              >
                <option value="">Select designation</option>
                {meta.designations
                  .filter((d: any) => !form.departmentId || d.departmentId === null || String(d.departmentId) === form.departmentId)
                  .map((d: any) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                {canCreateOrgMaster && <option value="__add_new__">+ Add New Designation</option>}
              </select>
            </div>

            <DynamicOrgUnitSelect
              labelPrefix="Organizational Unit (Dynamic Hierarchy)"
              value={form.organizationalUnitId}
              onChange={(unitId) => setForm((prev) => ({ ...prev, organizationalUnitId: unitId }))}
            />

            {inlineMaster === "designation" && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-orange-900">New Designation</span>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineMaster(null);
                      setInlineMasterError(null);
                    }}
                    className="text-xs text-slate-500 hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Designation title *"
                    value={newDesignation.title}
                    onChange={(e) => setNewDesignation({ ...newDesignation, title: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="text"
                    placeholder="Level (default: L3)"
                    value={newDesignation.level}
                    onChange={(e) => setNewDesignation({ ...newDesignation, level: e.target.value.toUpperCase() })}
                    className={inputClass}
                  />
                </div>
                {inlineMasterError && <p className="text-[11px] text-rose-600">{inlineMasterError}</p>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={inlineMasterSaving}
                    onClick={() => handleCreateInlineMaster("designation")}
                    className={primaryBtnClass}
                  >
                    {inlineMasterSaving ? "Saving..." : "Save Designation"}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employment Type
                </label>
                <select
                  value={form.employmentType}
                  onChange={(e) => setForm({ ...form, employmentType: e.target.value })}
                  className={inputClass}
                >
                  <option value="full_time">Full Time</option>
                  <option value="part_time">Part Time</option>
                  <option value="contract">Contract</option>
                  <option value="intern">Intern</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employment Status
                </label>
                <select
                  value={form.employmentStatus}
                  onChange={(e) => setForm({ ...form, employmentStatus: e.target.value })}
                  className={inputClass}
                >
                  <option value="active">Active</option>
                  <option value="probation">Probation</option>
                  <option value="notice_period">Notice Period</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Login & Access */}
          {canProvisionAccess && (
            <div className="space-y-3">
              <div className="border-b border-stone-200 pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-orange-700">
                  Login &amp; Access
                </h3>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={createLogin}
                    onChange={(e) => setCreateLogin(e.target.checked)}
                    className="w-4 h-4 rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                  />
                  <div>
                    <span className="text-xs font-semibold text-ink block">Create Login Account</span>
                    <span className="text-[11px] text-ink-muted block">
                      Generates a one-time temporary password; employee must change it on first login
                    </span>
                  </div>
                </label>

                {createLogin && availableRoles.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Account Role
                    </label>
                    <select
                      value={createRoleId}
                      onChange={(e) => setCreateRoleId(e.target.value)}
                      className={inputClass}
                    >
                      {availableRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={creatingEmployee}
              className={secondaryBtnClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={creatingEmployee} className={primaryBtnClass}>
              {creatingEmployee ? "Creating..." : "Create Employee"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Bulk CSV Import Drawer */}
      <Drawer
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Employee CSV Import"
        subtitle="Format: employeeCode, fullName, email, phone, dateOfJoining, employmentType"
      >
        <form onSubmit={handleBulkImport} className="space-y-4">
          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className={`${inputClass} font-mono`}
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Import Rows
            </button>
          </div>
        </form>
      </Drawer>

      {oneTimeCredentials && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="one-time-credentials-title"
        >
          <div className="bg-surface border border-border-subtle rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="one-time-credentials-title" className="text-base font-bold text-ink">
                    Employee Login Created
                  </h3>
                  <p className="text-xs text-ink-muted">{oneTimeCredentials.fullName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOneTimeCredentials(null);
                  setCopiedField(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-ink hover:bg-stone-100 transition-colors"
                aria-label="Close credentials modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Shown only once:</strong> This temporary password will not be shown again. Share
                it securely with the employee; they will be forced to change it on first login.
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-ink-muted">Login Email</div>
                  <div className="font-mono text-ink font-semibold truncate">{oneTimeCredentials.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyCredential("email", oneTimeCredentials.email)}
                  className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-ink font-medium inline-flex items-center gap-1 shrink-0"
                >
                  {copiedField === "email" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" /> Copy
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-ink-muted">Temporary Password</div>
                  <div className="font-mono text-ink font-semibold select-all break-all">
                    {oneTimeCredentials.temporaryPassword}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyCredential("password", oneTimeCredentials.temporaryPassword)}
                  className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-ink font-medium inline-flex items-center gap-1 shrink-0"
                >
                  {copiedField === "password" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" /> Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-1 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  handleCopyCredential(
                    "both",
                    `Email: ${oneTimeCredentials.email}\nTemporary Password: ${oneTimeCredentials.temporaryPassword}`
                  )
                }
                className={secondaryBtnClass}
              >
                {copiedField === "both" ? "Copied Both" : "Copy Credentials"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOneTimeCredentials(null);
                  setCopiedField(null);
                }}
                className={primaryBtnClass}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
