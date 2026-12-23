import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  Check,
  Clock,
  FolderKanban,
  GitPullRequest,
  History,
  MapPin,
  Plus,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  Avatar,
  Drawer,
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

const ALLOC_OPTIONS = [25, 50, 75, 100];

const STATUS_BADGE: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  upcoming: "bg-blue-50 text-blue-700 border-blue-200",
  planned: "bg-blue-50 text-blue-700 border-blue-200",
  on_hold: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-stone-100 text-stone-700 border-stone-200",
  released: "bg-rose-50 text-rose-700 border-rose-200",
  cancelled: "bg-rose-50 text-rose-700 border-rose-200",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  pm_approved: "bg-indigo-50 text-indigo-700 border-indigo-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
};

const Badge: React.FC<{ value: string }> = ({ value }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide border whitespace-nowrap ${
      STATUS_BADGE[value] || "bg-stone-100 text-stone-700 border-stone-200"
    }`}
  >
    {value.replace(/_/g, " ")}
  </span>
);

export const EssProjectsView: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  mode?: "employee" | "manage";
  initialChangeRequestOpen?: boolean;
  onConsumeIntent?: () => void;
}> = ({ onNotify, mode = "employee", initialChangeRequestOpen = false, onConsumeIntent }) => {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [myData, setMyData] = useState<any>(null);
  const [manageData, setManageData] = useState<any>(null);
  const [allAssigns, setAllAssigns] = useState<any[]>([]);
  const [allChangeReqs, setAllChangeReqs] = useState<any[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [subTab, setSubTab] = useState<"active" | "history" | "requests" | "manage">(
    mode === "manage" ? "manage" : "active"
  );

  // Drawers
  const [changeOpen, setChangeOpen] = useState(false);
  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<any>(null);

  const [changeForm, setChangeForm] = useState({
    currentProjectId: "",
    requestedProjectId: "",
    reasonCategory: "role_change",
    reason: "",
    preferredEffectiveDate: new Date().toISOString().slice(0, 10),
    remarks: "",
  });

  const [projForm, setProjForm] = useState({
    name: "",
    code: "",
    clientName: "",
    isClientConfidential: false,
    location: "",
    description: "",
    objectives: "",
    techStack: "",
    startDate: new Date().toISOString().slice(0, 10),
    expectedEndDate: "",
    projectManagerId: "",
    status: "active",
  });

  const [assignForm, setAssignForm] = useState({
    projectId: "",
    employeeIds: [] as number[],
    role: "Software Engineer",
    startDate: new Date().toISOString().slice(0, 10),
    expectedEndDate: "",
    allocationPct: 50,
    workLocation: "",
    responsibilities: "",
    remarks: "",
    allowOverAllocation: false,
  });

  const [releaseForm, setReleaseForm] = useState({
    releaseReason: "",
    status: "released" as "released" | "completed",
    actualEndDate: new Date().toISOString().slice(0, 10),
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [myRes, listRes, reqRes] = await Promise.all([
        apiFetch<any>("/api/projects/my"),
        apiFetch<any>("/api/projects"),
        apiFetch<any>("/api/projects/change-requests"),
      ]);
      setMyData(myRes);
      setManageData(listRes);
      setAllChangeReqs(reqRes.requests || []);
      if (myRes.active?.[0] && !changeForm.currentProjectId) {
        setChangeForm((f) => ({ ...f, currentProjectId: String(myRes.active[0].projectId) }));
      }
      if (listRes.canManage) {
        const asg = await apiFetch<any>("/api/projects/assignments/all").catch(() => ({ assignments: [] }));
        setAllAssigns(asg.assignments || []);
      }
    } catch (err: any) {
      onNotify(err.message || "Failed to load projects", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, changeForm.currentProjectId, onNotify]);

  useEffect(() => {
    loadAll();
  }, [apiFetch, mode]);

  useEffect(() => {
    if (initialChangeRequestOpen) {
      setChangeOpen(true);
      onConsumeIntent?.();
    }
  }, [initialChangeRequestOpen, onConsumeIntent]);

  const openProjectDetail = async (projectId: number) => {
    try {
      const res = await apiFetch<any>(`/api/projects/${projectId}`);
      setDetail(res);
      setSelectedProjectId(projectId);
    } catch (err: any) {
      onNotify(err.message || "Unable to open project details", "err");
    }
  };

  const submitChangeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/projects/change-requests", {
        method: "POST",
        body: JSON.stringify({
          currentProjectId: Number(changeForm.currentProjectId),
          requestedProjectId: changeForm.requestedProjectId ? Number(changeForm.requestedProjectId) : null,
          reasonCategory: changeForm.reasonCategory,
          reason: changeForm.reason,
          preferredEffectiveDate: changeForm.preferredEffectiveDate,
          remarks: changeForm.remarks || null,
        }),
      });
      onNotify("Project change request submitted");
      setChangeOpen(false);
      setChangeForm((f) => ({ ...f, reason: "", remarks: "" }));
      loadAll();
    } catch (err: any) {
      onNotify(err.message || "Failed to submit request", "err");
    }
  };

  const submitCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          ...projForm,
          projectManagerId: projForm.projectManagerId ? Number(projForm.projectManagerId) : null,
          techStack: projForm.techStack
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          expectedEndDate: projForm.expectedEndDate || null,
        }),
      });
      onNotify("Project created successfully");
      setCreateProjOpen(false);
      setProjForm({
        name: "",
        code: "",
        clientName: "",
        isClientConfidential: false,
        location: "",
        description: "",
        objectives: "",
        techStack: "",
        startDate: new Date().toISOString().slice(0, 10),
        expectedEndDate: "",
        projectManagerId: "",
        status: "active",
      });
      loadAll();
    } catch (err: any) {
      onNotify(err.message || "Project creation failed", "err");
    }
  };

  const submitAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignForm.projectId || assignForm.employeeIds.length === 0) {
      onNotify("Select a project and at least one employee", "err");
      return;
    }
    try {
      await apiFetch("/api/projects/assignments", {
        method: "POST",
        body: JSON.stringify({
          projectId: Number(assignForm.projectId),
          employeeIds: assignForm.employeeIds,
          role: assignForm.role,
          startDate: assignForm.startDate,
          expectedEndDate: assignForm.expectedEndDate || null,
          allocationPct: Number(assignForm.allocationPct),
          workLocation: assignForm.workLocation || null,
          responsibilities: assignForm.responsibilities || null,
          remarks: assignForm.remarks || null,
          allowOverAllocation: assignForm.allowOverAllocation,
        }),
      });
      onNotify("Employee(s) assigned to project");
      setAssignOpen(false);
      setAssignForm((f) => ({ ...f, employeeIds: [], responsibilities: "", remarks: "" }));
      loadAll();
      if (selectedProjectId) openProjectDetail(selectedProjectId);
    } catch (err: any) {
      onNotify(err.message || "Assignment failed", "err");
    }
  };

  const submitRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseTarget) return;
    try {
      await apiFetch(`/api/projects/assignments/${releaseTarget.id}/release`, {
        method: "POST",
        body: JSON.stringify(releaseForm),
      });
      onNotify("Assignment updated and history preserved");
      setReleaseTarget(null);
      setReleaseForm({
        releaseReason: "",
        status: "released",
        actualEndDate: new Date().toISOString().slice(0, 10),
      });
      loadAll();
      if (selectedProjectId) openProjectDetail(selectedProjectId);
    } catch (err: any) {
      onNotify(err.message || "Failed to release assignment", "err");
    }
  };

  const reviewChangeReq = async (id: number, decision: "pm_approved" | "approved" | "rejected") => {
    try {
      await apiFetch(`/api/projects/change-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      onNotify(`Request marked ${decision.replace("_", " ")}`);
      loadAll();
    } catch (err: any) {
      onNotify(err.message || "Review failed", "err");
    }
  };

  if (loading && !myData) return <TableSkeleton rows={5} cols={4} />;

  const canManage = Boolean(manageData?.canManage);

  // PROJECT DETAIL VIEW
  if (selectedProjectId && detail) {
    const p = detail.project;
    const myA = detail.myAssignment;
    return (
      <div className="space-y-5">
        <div className="bg-surface border border-border-subtle rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedProjectId(null);
                setDetail(null);
              }}
              className="p-2 rounded-xl border border-border-subtle hover:bg-stone-50 text-ink shrink-0"
              aria-label="Back to projects"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-md">
                  {p.code}
                </span>
                <Badge value={p.status} />
              </div>
              <h2 className="text-xl font-bold text-ink mt-1.5">{p.name}</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Client: <span className="font-medium text-ink">{p.clientName || "Internal"}</span> ·
                PM: <span className="font-medium text-ink">{p.projectManagerName || "Unassigned"}</span>
                {p.location ? ` · ${p.location}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {myA && myA.status === "active" && (
              <button
                type="button"
                onClick={() => {
                  setChangeForm((f) => ({ ...f, currentProjectId: String(p.id) }));
                  setChangeOpen(true);
                }}
                className={secondaryBtnClass}
              >
                <GitPullRequest className="w-3.5 h-3.5" /> Request Change
              </button>
            )}
            {detail.canManage && (
              <button
                type="button"
                onClick={() => {
                  setAssignForm((f) => ({ ...f, projectId: String(p.id) }));
                  setAssignOpen(true);
                }}
                className={primaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Assign Employee
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Overview */}
          <div className="lg:col-span-7 bg-surface border border-border-subtle rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-ink">Project Overview</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              {p.description || "No project description provided."}
            </p>
            {p.objectives && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-1">
                  Objectives
                </p>
                <p className="text-xs text-ink leading-relaxed">{p.objectives}</p>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-border-subtle text-xs">
              <div>
                <p className="text-ink-muted">Start Date</p>
                <p className="font-mono font-semibold text-ink mt-0.5">{p.startDate}</p>
              </div>
              <div>
                <p className="text-ink-muted">Expected End</p>
                <p className="font-mono font-semibold text-ink mt-0.5">{p.expectedEndDate || "Ongoing"}</p>
              </div>
              <div>
                <p className="text-ink-muted">Branch</p>
                <p className="font-semibold text-ink mt-0.5">{p.branchName || "All Branches"}</p>
              </div>
            </div>
            {p.techStack?.length > 0 && (
              <div className="pt-2 border-t border-border-subtle">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">
                  Tech Stack
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {p.techStack.map((t: string) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded-md bg-stone-100 text-ink text-[11px] font-mono"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* My Assignment Details */}
          <div className="lg:col-span-5 bg-surface border border-border-subtle rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-ink">My Assignment Details</h3>
            {myA ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between py-1.5 border-b border-stone-100">
                  <span className="text-ink-muted">Assigned Role</span>
                  <span className="font-semibold text-ink">{myA.role}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-stone-100">
                  <span className="text-ink-muted">Project Joining Date</span>
                  <span className="font-mono text-ink">{myA.joiningDate}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-stone-100">
                  <span className="text-ink-muted">Start → Expected Release</span>
                  <span className="font-mono text-ink">
                    {myA.startDate} → {myA.expectedEndDate || "TBD"}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-stone-100">
                  <span className="text-ink-muted">Allocation</span>
                  <span className="font-mono font-bold text-primary">{myA.allocationPct}%</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-stone-100">
                  <span className="text-ink-muted">Status</span>
                  <Badge value={myA.status} />
                </div>
                {myA.responsibilities && (
                  <div className="pt-1">
                    <p className="text-ink-muted mb-1">Responsibilities</p>
                    <p className="text-ink leading-relaxed">{myA.responsibilities}</p>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-ink-muted">You are viewing this project as a manager/administrator.</p>
            )}
          </div>
        </div>

        {/* Team Table */}
        <div className={tableCardClass}>
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink inline-flex items-center gap-2">
              <Users className="w-4 h-4 text-orange-600" /> Project Team ({detail.team.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Project Role</th>
                  <th className="py-3 px-4">Joined</th>
                  <th className="py-3 px-4">Status</th>
                  {detail.canManage && <th className="py-3 px-4">Allocation</th>}
                  {detail.canManage && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {detail.team.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                      No team members assigned yet.
                    </td>
                  </tr>
                ) : (
                  detail.team.map((m: any) => (
                    <tr key={m.assignmentId} className={tableRowClass}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                          <div>
                            <p className="font-semibold text-ink">{m.fullName}</p>
                            <p className="text-[11px] font-mono text-ink-muted">{m.employeeCode}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-ink">{m.role}</td>
                      <td className="py-3 px-4 font-mono text-ink-muted">{m.joiningDate}</td>
                      <td className="py-3 px-4">
                        <Badge value={m.status} />
                      </td>
                      {detail.canManage && (
                        <td className="py-3 px-4 font-mono font-semibold text-ink">
                          {m.allocationPct}%
                        </td>
                      )}
                      {detail.canManage && (
                        <td className="py-3 px-4 text-right">
                          {m.status === "active" && (
                            <button
                              type="button"
                              onClick={() => setReleaseTarget({ id: m.assignmentId, name: m.fullName })}
                              className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                            >
                              Release
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Release & Assign Drawers */}
        <Drawer open={Boolean(releaseTarget)} onClose={() => setReleaseTarget(null)} title="Release from Project" subtitle={releaseTarget?.name}>
          <form onSubmit={submitRelease} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Final Status</label>
              <select
                value={releaseForm.status}
                onChange={(e) => setReleaseForm({ ...releaseForm, status: e.target.value as any })}
                className={inputClass}
              >
                <option value="released">Released</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Actual End Date</label>
              <input
                type="date"
                required
                value={releaseForm.actualEndDate}
                onChange={(e) => setReleaseForm({ ...releaseForm, actualEndDate: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Release Reason</label>
              <textarea
                rows={3}
                required
                value={releaseForm.releaseReason}
                onChange={(e) => setReleaseForm({ ...releaseForm, releaseReason: e.target.value })}
                className={inputClass}
                placeholder="History will be preserved automatically..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReleaseTarget(null)} className={secondaryBtnClass}>Cancel</button>
              <button type="submit" className={primaryBtnClass}>Confirm Release</button>
            </div>
          </form>
        </Drawer>
      </div>
    );
  }

  const activeTotalPct = Number(myData?.totalActiveAllocation || 0);

  return (
    <div className="space-y-5">
      {/* Allocation Summary Bar */}
      <div className="bg-surface border border-border-subtle rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 flex-1 min-w-[240px]">
          <div className="flex items-center justify-between max-w-md">
            <span className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
              <FolderKanban className="w-4 h-4 text-orange-600" />
              My Active Allocation
            </span>
            <span
              className={`font-mono text-xs font-bold ${
                activeTotalPct > 100 ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {activeTotalPct}% / 100%
            </span>
          </div>
          <div className="h-2 max-w-md rounded-full bg-stone-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                activeTotalPct > 100 ? "bg-rose-500" : "bg-emerald-500"
              }`}
              style={{ width: `${Math.min(activeTotalPct, 100)}%` }}
            />
          </div>
          <p className="text-[11px] text-ink-muted">
            {myData?.active?.length || 0} active project(s) · {myData?.upcoming?.length || 0} upcoming · {myData?.history?.length || 0} past assignments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(myData?.active?.length || 0) > 0 && (
            <button type="button" onClick={() => setChangeOpen(true)} className={secondaryBtnClass}>
              <GitPullRequest className="w-3.5 h-3.5" /> Request Project Change
            </button>
          )}
          {canManage && (
            <>
              <button type="button" onClick={() => setAssignOpen(true)} className={secondaryBtnClass}>
                <Users className="w-3.5 h-3.5" /> Assign Team
              </button>
              <button type="button" onClick={() => setCreateProjOpen(true)} className={primaryBtnClass}>
                <Plus className="w-3.5 h-3.5" /> New Project
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "active", label: `My Projects (${(myData?.active?.length || 0) + (myData?.upcoming?.length || 0)})` },
          { key: "history", label: `History (${myData?.history?.length || 0})` },
          { key: "requests", label: `Change Requests (${allChangeReqs.length})` },
          ...(canManage ? [{ key: "manage", label: `Project Master (${manageData?.projects?.length || 0})` }] : []),
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              subTab === t.key
                ? "bg-stone-900 text-white border-stone-900"
                : "bg-surface text-ink-muted border-border-subtle hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Active & Upcoming Cards */}
      {subTab === "active" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...(myData?.active || []), ...(myData?.upcoming || [])].length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3">
              <EmptyState
                title="No active project assignments"
                description="Once a Project Manager or HR assigns you to a project, it will appear here."
              />
            </div>
          ) : (
            [...(myData?.active || []), ...(myData?.upcoming || [])].map((a: any) => (
              <button
                key={a.id}
                type="button"
                onClick={() => openProjectDetail(a.projectId)}
                className="text-left bg-surface border border-border-subtle rounded-2xl p-5 hover:border-orange-300 hover:shadow-md transition-all space-y-3 group cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded">
                      {a.projectCode}
                    </span>
                    <h3 className="text-sm font-bold text-ink mt-1.5 group-hover:text-orange-700 transition-colors">
                      {a.projectName}
                    </h3>
                  </div>
                  <Badge value={a.status} />
                </div>

                <p className="text-xs text-ink-muted">
                  Client: <span className="text-ink font-medium">{a.clientName || "Internal"}</span>
                </p>

                <div className="space-y-1.5 text-[11px] text-ink-muted pt-2 border-t border-stone-100">
                  <div className="flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-medium text-ink">{a.role}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    <span>PM: {a.projectManagerName || "Not assigned"}</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>Joined {a.joiningDate}</span>
                    {a.expectedEndDate && <span>→ {a.expectedEndDate}</span>}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <span className="text-[11px] text-ink-muted">Allocation</span>
                  <span className="font-mono text-xs font-bold text-primary">{a.allocationPct}%</span>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {/* History */}
      {subTab === "history" && (
        <div className={tableCardClass}>
          <div className="px-5 py-4 border-b border-border-subtle flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-ink">Project Assignment History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Allocation</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {(myData?.history || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                      No past project assignments yet.
                    </td>
                  </tr>
                ) : (
                  (myData?.history || []).map((a: any) => (
                    <tr key={a.id} className={tableRowClass}>
                      <td className="py-3 px-4 font-semibold text-ink">{a.projectName}</td>
                      <td className="py-3 px-4 text-ink-muted">{a.role}</td>
                      <td className="py-3 px-4 font-mono text-ink-muted">
                        {a.joiningDate} → {a.actualEndDate || a.expectedEndDate || "—"}
                      </td>
                      <td className="py-3 px-4 font-mono text-ink">{a.allocationPct}%</td>
                      <td className="py-3 px-4 text-ink-muted">{a.releaseReason || "—"}</td>
                      <td className="py-3 px-4">
                        <Badge value={a.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Change Requests */}
      {subTab === "requests" && (
        <div className={tableCardClass}>
          <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Project Change Requests</h3>
          </div>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Current → Requested</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Effective Date</th>
                  <th className="py-3 px-4">Status</th>
                  {canManage && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {allChangeReqs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                      No project change requests submitted.
                    </td>
                  </tr>
                ) : (
                  allChangeReqs.map((r: any) => (
                    <tr key={r.id} className={tableRowClass}>
                      <td className="py-3 px-4 font-semibold text-ink">{r.employeeName}</td>
                      <td className="py-3 px-4 text-xs">
                        {r.currentProjectName} →{" "}
                        <span className="font-semibold text-ink">
                          {r.requestedProjectName || "Release / Reassign"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-ink-muted max-w-xs truncate">{r.reason}</td>
                      <td className="py-3 px-4 font-mono text-ink-muted">{r.preferredEffectiveDate}</td>
                      <td className="py-3 px-4">
                        <Badge value={r.status} />
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {(r.status === "pending" || r.status === "pm_approved") && (
                            <>
                              <button
                                type="button"
                                onClick={() => reviewChangeReq(r.id, "approved")}
                                className="text-emerald-700 font-semibold text-xs hover:underline"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => reviewChangeReq(r.id, "rejected")}
                                className="text-rose-600 font-semibold text-xs hover:underline"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manage Console (HR / Admin / PM) */}
      {subTab === "manage" && canManage && (
        <div className="space-y-5">
          <div className={tableCardClass}>
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">All Organisation Projects</h3>
            </div>
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr className={tableHeadRowClass}>
                    <th className="py-3 px-4">Project</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Project Manager</th>
                    <th className="py-3 px-4">Active Team</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClass}>
                  {(manageData?.projects || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                        No projects created yet. Click &ldquo;New Project&rdquo; to get started.
                      </td>
                    </tr>
                  ) : (
                    (manageData?.projects || []).map((p: any) => (
                      <tr key={p.id} className={tableRowClass}>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-ink">{p.name}</p>
                          <p className="font-mono text-[11px] text-ink-muted">{p.code}</p>
                        </td>
                        <td className="py-3 px-4 text-ink-muted">{p.clientName || "Internal"}</td>
                        <td className="py-3 px-4 text-ink">{p.projectManagerName || "—"}</td>
                        <td className="py-3 px-4 font-mono text-ink">{p.activeMemberCount}</td>
                        <td className="py-3 px-4">
                          <Badge value={p.status} />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openProjectDetail(p.id)}
                            className="text-xs font-semibold text-primary hover:underline"
                          >
                            Manage Team →
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {allAssigns.length > 0 && (
            <div className={tableCardClass}>
              <div className="px-5 py-4 border-b border-border-subtle">
                <h3 className="text-sm font-semibold text-ink">Full Assignment History Log</h3>
              </div>
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr className={tableHeadRowClass}>
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Project</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Allocation</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {allAssigns.slice(0, 20).map((a: any) => (
                      <tr key={a.id} className={tableRowClass}>
                        <td className="py-3 px-4 font-semibold text-ink">{a.employeeName}</td>
                        <td className="py-3 px-4 text-ink">{a.projectName}</td>
                        <td className="py-3 px-4 text-ink-muted">{a.role}</td>
                        <td className="py-3 px-4 font-mono text-ink">{a.allocationPct}%</td>
                        <td className="py-3 px-4">
                          <Badge value={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Request Project Change Drawer */}
      <Drawer open={changeOpen} onClose={() => setChangeOpen(false)} title="Request Project Change">
        <form onSubmit={submitChangeRequest} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Current Project</label>
            <select
              required
              value={changeForm.currentProjectId}
              onChange={(e) => setChangeForm({ ...changeForm, currentProjectId: e.target.value })}
              className={inputClass}
            >
              <option value="">Select current project</option>
              {(myData?.active || []).map((a: any) => (
                <option key={a.projectId} value={a.projectId}>
                  {a.projectName} ({a.projectCode})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Requested Project (Optional)</label>
            <select
              value={changeForm.requestedProjectId}
              onChange={(e) => setChangeForm({ ...changeForm, requestedProjectId: e.target.value })}
              className={inputClass}
            >
              <option value="">Any / Release only</option>
              {(myData?.availableProjects || []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Reason Category</label>
            <select
              value={changeForm.reasonCategory}
              onChange={(e) => setChangeForm({ ...changeForm, reasonCategory: e.target.value })}
              className={inputClass}
            >
              <option value="project_completed">Project Completed</option>
              <option value="resource_allocation">Resource Allocation Change</option>
              <option value="role_change">Role Change</option>
              <option value="requirements_changed">Project Requirements Changed</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Preferred Effective Date</label>
            <input
              type="date"
              required
              value={changeForm.preferredEffectiveDate}
              onChange={(e) => setChangeForm({ ...changeForm, preferredEffectiveDate: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Reason & Details</label>
            <textarea
              rows={3}
              required
              value={changeForm.reason}
              onChange={(e) => setChangeForm({ ...changeForm, reason: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setChangeOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Submit Request</button>
          </div>
        </form>
      </Drawer>

      {/* Create Project Drawer */}
      <Drawer open={createProjOpen} onClose={() => setCreateProjOpen(false)} title="Create New Project">
        <form onSubmit={submitCreateProject} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Project Name</label>
              <input required value={projForm.name} onChange={(e) => setProjForm({ ...projForm, name: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Project Code</label>
              <input required value={projForm.code} onChange={(e) => setProjForm({ ...projForm, code: e.target.value })} className={inputClass} placeholder="PRJ-01" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Client Name</label>
              <input value={projForm.clientName} onChange={(e) => setProjForm({ ...projForm, clientName: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Project Manager</label>
              <select value={projForm.projectManagerId} onChange={(e) => setProjForm({ ...projForm, projectManagerId: e.target.value })} className={inputClass}>
                <option value="">Unassigned</option>
                {(manageData?.employees || []).map((e: any) => (
                  <option key={e.id} value={e.id}>{e.fullName}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={projForm.isClientConfidential}
              onChange={(e) => setProjForm({ ...projForm, isClientConfidential: e.target.checked })}
            />
            Hide client name from non-manager team members (Confidential)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Start Date</label>
              <input type="date" required value={projForm.startDate} onChange={(e) => setProjForm({ ...projForm, startDate: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Expected End Date</label>
              <input type="date" value={projForm.expectedEndDate} onChange={(e) => setProjForm({ ...projForm, expectedEndDate: e.target.value })} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Tech Stack (comma separated)</label>
            <input value={projForm.techStack} onChange={(e) => setProjForm({ ...projForm, techStack: e.target.value })} className={inputClass} placeholder="React, Node.js, PostgreSQL" />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Description</label>
            <textarea rows={3} value={projForm.description} onChange={(e) => setProjForm({ ...projForm, description: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateProjOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Create Project</button>
          </div>
        </form>
      </Drawer>

      {/* Assign Employees Drawer */}
      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Employee(s) to Project">
        <form onSubmit={submitAssign} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Project</label>
            <select
              required
              value={assignForm.projectId}
              onChange={(e) => setAssignForm({ ...assignForm, projectId: e.target.value })}
              className={inputClass}
            >
              <option value="">Select project</option>
              {(manageData?.projects || []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Select Employees (Multi-select)</label>
            <div className="max-h-40 overflow-y-auto border border-border-subtle rounded-xl divide-y divide-stone-100">
              {(manageData?.employees || []).map((emp: any) => {
                const checked = assignForm.employeeIds.includes(emp.id);
                return (
                  <label key={emp.id} className="flex items-center justify-between px-3 py-2 text-xs hover:bg-stone-50 cursor-pointer">
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setAssignForm((f) => ({
                            ...f,
                            employeeIds: e.target.checked
                              ? [...f.employeeIds, emp.id]
                              : f.employeeIds.filter((id) => id !== emp.id),
                          }))
                        }
                      />
                      <span className="font-medium text-ink">{emp.fullName}</span>
                    </span>
                    <span className={`font-mono text-[10px] ${emp.activeAllocationPct >= 100 ? "text-rose-600 font-semibold" : "text-ink-muted"}`}>
                      {emp.activeAllocationPct}% allocated
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Project Role</label>
              <input required value={assignForm.role} onChange={(e) => setAssignForm({ ...assignForm, role: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Allocation %</label>
              <div className="flex gap-1.5">
                {ALLOC_OPTIONS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setAssignForm({ ...assignForm, allocationPct: pct })}
                    className={`flex-1 py-2 rounded-lg text-xs font-mono font-semibold border ${
                      assignForm.allocationPct === pct
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-surface text-ink border-border-subtle"
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Start Date</label>
              <input type="date" required value={assignForm.startDate} onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Expected End Date</label>
              <input type="date" value={assignForm.expectedEndDate} onChange={(e) => setAssignForm({ ...assignForm, expectedEndDate: e.target.value })} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Responsibilities</label>
            <textarea rows={2} value={assignForm.responsibilities} onChange={(e) => setAssignForm({ ...assignForm, responsibilities: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAssignOpen(false)} className={secondaryBtnClass}>Cancel</button>
            <button type="submit" className={primaryBtnClass}>Assign Selected</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
