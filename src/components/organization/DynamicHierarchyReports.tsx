import React, { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  EmptyState,
  StatusText,
  TableSkeleton,
  inputClass,
  secondaryBtnClass,
  tableBodyClass,
  tableCardClass,
  tableClass,
  tableHeadRowClass,
  tableRowClass,
} from "../ui/Primitives.tsx";

interface ReportLevel {
  id: number;
  displayName: string;
  pluralName: string;
}

interface ReportRow {
  unitId: number;
  unitName: string;
  unitCode: string;
  levelDisplayName: string;
  status: string;
  pathText: string;
  directHeadcount: number;
  totalHeadcount: number;
  activeCount: number;
  probationCount: number;
  inactiveCount: number;
  presentRecords: number;
  lateRecords: number;
  absentRecords: number;
  approvedLeaveDays: number;
  activeProjectsCount: number;
  activeProjectAllocations: number;
}

export const DynamicHierarchyReports: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  refreshSignal?: number;
}> = ({ onNotify, refreshSignal = 0 }) => {
  const { apiFetch } = useAuth();
  const [levels, setLevels] = useState<ReportLevel[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  );
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ fromDate });
      if (selectedLevelId) qs.set("levelId", selectedLevelId);
      const res = await apiFetch<{
        levels: ReportLevel[];
        selectedLevelId: number | null;
        rows: ReportRow[];
      }>(`/api/org-hierarchy/reports/summary?${qs.toString()}`);
      setLevels(res.levels || []);
      if (!selectedLevelId && res.selectedLevelId) {
        setSelectedLevelId(String(res.selectedLevelId));
      }
      setRows(res.rows || []);
    } catch (err: any) {
      onNotify(err.message || "Failed to load dynamic hierarchy report", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, fromDate, onNotify, selectedLevelId]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams({ fromDate });
      if (selectedLevelId) qs.set("levelId", selectedLevelId);
      const csv = await apiFetch<string>(`/api/org-hierarchy/reports/export?${qs.toString()}`);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `org-hierarchy-report-${fromDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify("Hierarchy report exported to CSV");
    } catch (err: any) {
      onNotify(err.message || "CSV export failed", "err");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border-subtle rounded-xl p-3.5 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Group By Hierarchy Level
            </label>
            <select
              value={selectedLevelId}
              onChange={(e) => setSelectedLevelId(e.target.value)}
              className={`${inputClass} min-w-[190px]`}
            >
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.pluralName} ({l.displayName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Metrics From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || rows.length === 0}
          className={secondaryBtnClass}
        >
          <Download className="w-3.5 h-3.5" />
          {exporting ? "Exporting..." : "Export CSV"}
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No reportable units at this level"
          description="Create organizational units and assign employees to view live headcount, attendance, leave, and project allocation rollups."
        />
      ) : (
        <div className={tableCardClass}>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4">Unit & Path</th>
                  <th className="py-3 px-4">Headcount (Direct / Total)</th>
                  <th className="py-3 px-4">Active / Prob. / Inact.</th>
                  <th className="py-3 px-4">Attendance (P / L / A)</th>
                  <th className="py-3 px-4">Leave Days</th>
                  <th className="py-3 px-4">Projects (Proj / Alloc)</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {rows.map((r) => (
                  <tr key={r.unitId} className={tableRowClass}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{r.unitName}</div>
                      <div className="text-[11px] text-ink-muted">{r.pathText}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink">
                      {r.directHeadcount} / <strong className="font-semibold">{r.totalHeadcount}</strong>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink-muted">
                      {r.activeCount} / {r.probationCount} / {r.inactiveCount}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink-muted">
                      <span className="text-emerald-700">{r.presentRecords}</span> /{" "}
                      <span className="text-amber-700">{r.lateRecords}</span> /{" "}
                      <span className="text-rose-700">{r.absentRecords}</span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink">
                      {r.approvedLeaveDays}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink-muted">
                      {r.activeProjectsCount} / {r.activeProjectAllocations}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
