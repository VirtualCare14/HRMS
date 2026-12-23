import React, { useCallback, useEffect, useState } from "react";
import { Lock, Search, Users } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
  TableSkeleton,
  inputClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

const REL_BADGE: Record<string, string> = {
  direct: "bg-emerald-50 text-emerald-700 border-emerald-200",
  indirect: "bg-sky-50 text-sky-700 border-sky-200",
  managed: "bg-stone-100 text-stone-700 border-stone-200",
};

export const MssTeamView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
}> = ({ onNotify }) => {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [deptId, setDeptId] = useState("");
  const [desigId, setDesigId] = useState("");
  const [projId, setProjId] = useState("");
  const [status, setStatus] = useState("");
  const [reportType, setReportType] = useState("all");

  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (deptId) qs.set("departmentId", deptId);
      if (desigId) qs.set("designationId", desigId);
      if (projId) qs.set("projectId", projId);
      if (status) qs.set("status", status);
      if (reportType !== "all") qs.set("reportType", reportType);
      const res = await apiFetch<any>(`/api/mss/team?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      onNotify(err.message || "Failed to load team", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, deptId, desigId, onNotify, projId, reportType, search, status]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  const openProfile = async (id: number) => {
    setSelectedEmpId(id);
    setProfile(null);
    setProfileLoading(true);
    try {
      const res = await apiFetch<any>(`/api/mss/team/${id}`);
      setProfile(res);
    } catch (err: any) {
      onNotify(err.message || "Unable to load profile", "err");
      setSelectedEmpId(null);
    } finally {
      setProfileLoading(false);
    }
  };

  if (loading && !data) return <TableSkeleton rows={6} cols={6} />;

  const list: any[] = data?.employees || [];
  const filters = data?.filters || { departments: [], designations: [], projects: [] };

  return (
    <div className="space-y-4">
      {/* Simple Search & Filter Bar */}
      <div className={`${tableCardClass} p-4 flex flex-wrap items-center gap-2.5`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, or email..."
            className={`${inputClass} pl-8`}
          />
        </div>
        <select value={reportType} onChange={(e) => setReportType(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="all">All Reports</option>
          <option value="direct">Direct Reports</option>
          <option value="indirect">Indirect Reports</option>
        </select>
        <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All Departments</option>
          {filters.departments.map((d: any) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <select value={desigId} onChange={(e) => setDesigId(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All Designations</option>
          {filters.designations.map((d: any) => (
            <option key={d.id} value={d.id}>{d.title}</option>
          ))}
        </select>
        <select value={projId} onChange={(e) => setProjId(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All Projects</option>
          {filters.projects.map((p: any) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">All Status</option>
          <option value="active">Active</option>
          <option value="probation">Probation</option>
          <option value="resigned">Resigned</option>
        </select>
      </div>

      {/* Team Table */}
      <div className={tableCardClass}>
        <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" /> My Reporting Team ({list.length})
          </h3>
        </div>
        {list.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching team members"
              description="Try clearing your search or filters to view your authorized reporting employees."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Role & Dept</th>
                  <th className="py-3 px-4">Relation</th>
                  <th className="py-3 px-4">Current Project</th>
                  <th className="py-3 px-4">Today</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {list.map((emp) => (
                  <tr key={emp.id} className={tableRowClass}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                        <div>
                          <p className="font-semibold text-ink">{emp.fullName}</p>
                          <p className="font-mono text-[11px] text-ink-muted">{emp.employeeCode}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-xs font-medium text-ink">{emp.designationTitle}</p>
                      <p className="text-[11px] text-ink-muted">{emp.departmentName}</p>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                          REL_BADGE[emp.reportingRelation] || REL_BADGE.managed
                        }`}
                      >
                        {emp.reportingRelation}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {emp.currentProjects.length === 0 ? (
                        <span className="text-amber-700 font-medium">Bench (0%)</span>
                      ) : (
                        <div>
                          <p className="font-medium text-ink truncate max-w-[180px]">
                            {emp.currentProjects[0].name}
                            {emp.currentProjects.length > 1 ? ` +${emp.currentProjects.length - 1}` : ""}
                          </p>
                          <p className="font-mono text-[10px] text-ink-muted">{emp.totalAllocationPct}% allocated</p>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[11px] font-semibold uppercase text-ink-muted">
                      {emp.attendanceStatus.replace(/_/g, " ")}
                    </td>
                    <td className="py-3 px-4 text-xs text-ink-muted">{emp.workLocation}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openProfile(emp.id)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        View →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Authorized Employee Profile Drawer */}
      <Drawer
        open={Boolean(selectedEmpId)}
        onClose={() => {
          setSelectedEmpId(null);
          setProfile(null);
        }}
        title={profile?.employee?.fullName || "Team Member Profile"}
        subtitle={profile?.employee ? `${profile.employee.employeeCode} · ${profile.employee.designationTitle}` : ""}
        widthClass="max-w-2xl"
      >
        {profileLoading || !profile ? (
          <TableSkeleton rows={5} cols={2} />
        ) : (
          <div className="space-y-5 text-xs">
            <div className="rounded-xl bg-stone-50 border border-border-subtle p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div><p className="text-ink-muted">Department</p><p className="font-semibold text-ink mt-0.5">{profile.employee.departmentName}</p></div>
              <div><p className="text-ink-muted">Branch</p><p className="font-semibold text-ink mt-0.5">{profile.employee.branchName}</p></div>
              <div><p className="text-ink-muted">Joined</p><p className="font-mono font-semibold text-ink mt-0.5">{profile.employee.dateOfJoining}</p></div>
              <div><p className="text-ink-muted">Reports To</p><p className="font-semibold text-ink mt-0.5">{profile.employee.reportingManagerName}</p></div>
              <div><p className="text-ink-muted">Work Email</p><p className="font-mono text-ink mt-0.5 truncate">{profile.employee.email}</p></div>
              <div><p className="text-ink-muted">Phone</p><p className="font-mono text-ink mt-0.5">{profile.employee.phone || "—"}</p></div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              Bank, identity documents, and confidential HR notes are hidden from manager view.
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl border border-border-subtle p-2.5"><p className="text-base font-bold font-mono text-emerald-700">{profile.attendanceSummary.present}</p><p className="text-[10px] text-ink-muted">Present (30d)</p></div>
              <div className="rounded-xl border border-border-subtle p-2.5"><p className="text-base font-bold font-mono text-amber-700">{profile.attendanceSummary.late}</p><p className="text-[10px] text-ink-muted">Late</p></div>
              <div className="rounded-xl border border-border-subtle p-2.5"><p className="text-base font-bold font-mono text-violet-700">{profile.attendanceSummary.onLeave}</p><p className="text-[10px] text-ink-muted">Leave</p></div>
              <div className="rounded-xl border border-border-subtle p-2.5"><p className="text-base font-bold font-mono text-ink">{profile.attendanceSummary.totalHours}h</p><p className="text-[10px] text-ink-muted">Hours</p></div>
            </div>

            <div>
              <h4 className="font-semibold text-ink mb-2">Leave Balances</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {profile.leaveBalances.map((b: any, i: number) => (
                  <div key={i} className="rounded-lg border border-border-subtle p-2.5">
                    <p className="text-[11px] text-ink-muted truncate">{b.leaveTypeName}</p>
                    <p className="font-mono font-bold text-ink mt-0.5">{b.available} / {b.allocated} days</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-ink mb-2">Project Assignments ({profile.projects.length})</h4>
              {profile.projects.length === 0 ? (
                <p className="text-ink-muted">No project assignments recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {profile.projects.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between border border-border-subtle rounded-lg px-3 py-2">
                      <div>
                        <p className="font-semibold text-ink">{p.projectName} <span className="font-mono text-[10px] text-ink-muted">({p.projectCode})</span></p>
                        <p className="text-[11px] text-ink-muted">{p.role} · {p.startDate}</p>
                      </div>
                      <span className="font-mono font-semibold text-ink">{p.allocationPct}% · {p.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {profile.onboarding && (
              <div className="rounded-xl border border-border-subtle p-3 flex items-center justify-between">
                <span className="font-semibold text-ink">Onboarding Progress ({profile.onboarding.lifecycleStage})</span>
                <span className="font-mono font-bold text-emerald-700">
                  {profile.onboarding.progressPct}% ({profile.onboarding.completedCount}/{profile.onboarding.totalCount})
                </span>
              </div>
            )}

            <div>
              <h4 className="font-semibold text-ink mb-2">Active Goals ({profile.goals.length})</h4>
              {profile.goals.length === 0 ? (
                <p className="text-ink-muted">No performance goals assigned yet.</p>
              ) : (
                <div className="space-y-2">
                  {profile.goals.map((g: any) => (
                    <div key={g.id} className="border border-border-subtle rounded-lg p-2.5">
                      <div className="flex justify-between font-medium text-ink">
                        <span>{g.title}</span>
                        <span className="font-mono">{g.progressPct}%</span>
                      </div>
                      <div className="h-1.5 bg-stone-100 rounded-full mt-1.5 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${g.progressPct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
