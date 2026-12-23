import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Database,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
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

interface LevelRecord {
  id: number;
  levelName: string;
  displayName: string;
  pluralName: string;
  description: string | null;
  displayOrder: number;
  parentLevelId: number | null;
  parentLevelName: string | null;
  isRequired: boolean;
  isActive: boolean;
  showInEmployeeForm: boolean;
  showInReports: boolean;
  unitCount: number;
  activeUnitCount: number;
  childLevelCount: number;
}

export const OrgStructureSettings: React.FC<{
  onNotify: (msg: string, tone?: "ok" | "err") => void;
  onStructureChanged?: () => void;
}> = ({ onNotify, onStructureChanged }) => {
  const { apiFetch, hasPermission } = useAuth();
  const canCreate = hasPermission("organization", "create");
  const canUpdate = hasPermission("organization", "update");
  const canDelete = hasPermission("organization", "delete");

  const [levels, setLevels] = useState<LevelRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<LevelRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    displayName: "",
    pluralName: "",
    description: "",
    parentLevelId: "",
    isRequired: false,
    isActive: true,
    showInEmployeeForm: true,
    showInReports: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ levels: LevelRecord[] }>("/api/org-hierarchy/levels?includeInactive=true");
      setLevels(res.levels || []);
    } catch (err: any) {
      onNotify(err.message || "Failed to load hierarchy levels", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    const lastLevel = levels.length > 0 ? levels[levels.length - 1] : null;
    setForm({
      displayName: "",
      pluralName: "",
      description: "",
      parentLevelId: lastLevel ? String(lastLevel.id) : "",
      isRequired: false,
      isActive: true,
      showInEmployeeForm: true,
      showInReports: true,
    });
    setDrawerOpen(true);
  };

  const openEdit = (lvl: LevelRecord) => {
    setEditing(lvl);
    setForm({
      displayName: lvl.displayName,
      pluralName: lvl.pluralName,
      description: lvl.description || "",
      parentLevelId: lvl.parentLevelId ? String(lvl.parentLevelId) : "",
      isRequired: lvl.isRequired,
      isActive: lvl.isActive,
      showInEmployeeForm: lvl.showInEmployeeForm,
      showInReports: lvl.showInReports,
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.displayName.trim()) {
      onNotify("Display name is required", "err");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        displayName: form.displayName.trim(),
        pluralName: form.pluralName.trim() || `${form.displayName.trim()}s`,
        description: form.description.trim() || null,
        parentLevelId: form.parentLevelId ? Number(form.parentLevelId) : null,
        isRequired: form.isRequired,
        isActive: form.isActive,
        showInEmployeeForm: form.showInEmployeeForm,
        showInReports: form.showInReports,
      };
      if (editing) {
        await apiFetch(`/api/org-hierarchy/levels/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onNotify(`Updated level "${payload.displayName}"`);
      } else {
        await apiFetch("/api/org-hierarchy/levels", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onNotify(`Created hierarchy level "${payload.displayName}"`);
      }
      setDrawerOpen(false);
      await load();
      onStructureChanged?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to save hierarchy level", "err");
    } finally {
      setSaving(false);
    }
  };

  const handleMoveOrder = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= levels.length) return;
    const reordered = [...levels];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setLevels(reordered);
    try {
      await apiFetch("/api/org-hierarchy/levels/reorder", {
        method: "PATCH",
        body: JSON.stringify({ orderedIds: reordered.map((l) => l.id) }),
      });
      onNotify("Hierarchy level order updated");
      await load();
      onStructureChanged?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to reorder levels", "err");
      await load();
    }
  };

  const handleToggleActive = async (lvl: LevelRecord) => {
    try {
      await apiFetch(`/api/org-hierarchy/levels/${lvl.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !lvl.isActive }),
      });
      onNotify(`${lvl.displayName} ${lvl.isActive ? "disabled" : "enabled"}`);
      await load();
      onStructureChanged?.();
    } catch (err: any) {
      onNotify(err.message || "Failed to update status", "err");
    }
  };

  const handleDelete = async (lvl: LevelRecord) => {
    try {
      await apiFetch(`/api/org-hierarchy/levels/${lvl.id}`, { method: "DELETE" });
      onNotify(`Deleted level "${lvl.displayName}"`);
      await load();
      onStructureChanged?.();
    } catch (err: any) {
      onNotify(err.message || "Cannot delete level", "err");
    }
  };

  const handleMigrateLegacy = async () => {
    setMigrating(true);
    try {
      const res = await apiFetch<{
        levelsCreated: number;
        unitsCreated: number;
        assignmentsCreated: number;
      }>("/api/org-hierarchy/migrate-legacy", { method: "POST" });
      onNotify(
        `Sync complete: ${res.unitsCreated} unit(s) and ${res.assignmentsCreated} assignment(s) linked`
      );
      await load();
      onStructureChanged?.();
    } catch (err: any) {
      onNotify(err.message || "Legacy migration failed", "err");
    } finally {
      setMigrating(false);
    }
  };

  // Visual preview chain
  const previewChain = (() => {
    const byParent = new Map<number | null, LevelRecord[]>();
    for (const l of levels) {
      if (!l.isActive) continue;
      const list = byParent.get(l.parentLevelId) ?? [];
      list.push(l);
      byParent.set(l.parentLevelId, list);
    }
    const items: Array<{ level: LevelRecord; depth: number }> = [];
    const walk = (parentId: number | null, depth: number, seen = new Set<number>()) => {
      const kids = byParent.get(parentId) ?? [];
      for (const k of kids) {
        if (seen.has(k.id)) continue;
        seen.add(k.id);
        items.push({ level: k, depth });
        walk(k.id, depth + 1, seen);
      }
    };
    walk(null, 0);
    return items;
  })();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">Organizational Structure Levels</h3>
          <p className="text-xs text-ink-muted mt-0.5 max-w-2xl">
            Configure unlimited hierarchy levels tailored to your company. You can define 1 level or 5+ levels with custom names, parent-child rules, and visibility controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={handleMigrateLegacy}
              disabled={migrating}
              className={secondaryBtnClass}
            >
              <Database className="w-3.5 h-3.5" />
              {migrating ? "Syncing..." : "Sync Legacy Departments"}
            </button>
          )}
          {canCreate && (
            <button type="button" onClick={openCreate} className={primaryBtnClass}>
              <Plus className="w-3.5 h-3.5" /> Add Level
            </button>
          )}
        </div>
      </div>

      {/* Live Hierarchy Blueprint */}
      {previewChain.length > 0 && (
        <div className="bg-surface border border-border-subtle rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2.5 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-primary" /> Active Structure Blueprint ({previewChain.length} level{previewChain.length === 1 ? "" : "s"})
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-ink">Organization</div>
            {previewChain.map(({ level, depth }) => (
              <div
                key={level.id}
                style={{ paddingLeft: `${(depth + 1) * 20}px` }}
                className="text-xs text-ink-muted flex items-center gap-2"
              >
                <span className="text-stone-300 font-mono">└──</span>
                <span className="font-medium text-ink">{level.displayName}</span>
                <span className="text-[11px] font-mono text-ink-muted">({level.unitCount} units)</span>
                {level.isRequired && (
                  <span className="text-[10px] font-semibold uppercase text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded">
                    Required
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <TableSkeleton rows={4} cols={6} />
      ) : levels.length === 0 ? (
        <EmptyState
          title="No hierarchy levels configured yet"
          description="Add your first organizational level (or click Sync Legacy Departments to convert existing departments seamlessly)."
          actionLabel={canCreate ? "Add First Level" : undefined}
          onAction={openCreate}
        />
      ) : (
        <div className={tableCardClass}>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr className={tableHeadRowClass}>
                  <th className="py-3 px-4 w-20">Order</th>
                  <th className="py-3 px-4">Level Name</th>
                  <th className="py-3 px-4">Parent Level</th>
                  <th className="py-3 px-4">Units</th>
                  <th className="py-3 px-4">Visibility</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={tableBodyClass}>
                {levels.map((lvl, idx) => (
                  <tr key={lvl.id} className={tableRowClass}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-mono font-semibold text-ink w-5 tabular-nums">
                          {lvl.displayOrder}
                        </span>
                        {canUpdate && (
                          <div className="flex flex-col">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveOrder(idx, -1)}
                              className="p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                              title="Move up"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === levels.length - 1}
                              onClick={() => handleMoveOrder(idx, 1)}
                              className="p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                              title="Move down"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{lvl.displayName}</div>
                      <div className="text-[11px] text-ink-muted">
                        Plural: {lvl.pluralName} · <span className="font-mono">{lvl.levelName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-ink-muted">
                      {lvl.parentLevelName || <span className="text-stone-400">Top level (Organization)</span>}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink">
                      {lvl.activeUnitCount} / {lvl.unitCount}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-ink-muted space-y-0.5">
                      <div>Forms: {lvl.showInEmployeeForm ? "Shown" : "Hidden"}</div>
                      <div>Reports: {lvl.showInReports ? "Shown" : "Hidden"}</div>
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={lvl.isActive ? "active" : "inactive"} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => openEdit(lvl)}
                            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
                            title="Edit level"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(lvl)}
                            className="px-2 py-1 rounded-lg text-[11px] font-medium border border-border-subtle text-ink-muted hover:text-ink hover:bg-surface-subtle"
                          >
                            {lvl.isActive ? "Disable" : "Enable"}
                          </button>
                        )}
                        {canDelete && lvl.unitCount === 0 && lvl.childLevelCount === 0 && (
                          <button
                            type="button"
                            onClick={() => handleDelete(lvl)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                            title="Delete empty level"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Edit Level — ${editing.displayName}` : "Create Hierarchy Level"}
        subtitle="Define custom level name, parent level relationship, and visibility settings"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Display Name *
              </label>
              <input
                required
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder="e.g. Division, Team, Cluster"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Plural Name
              </label>
              <input
                value={form.pluralName}
                onChange={(e) => setForm({ ...form, pluralName: e.target.value })}
                placeholder="Auto if blank"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Parent Level
            </label>
            <select
              value={form.parentLevelId}
              onChange={(e) => setForm({ ...form, parentLevelId: e.target.value })}
              className={inputClass}
            >
              <option value="">None (Top level directly under Organization)</option>
              {levels
                .filter((l) => !editing || l.id !== editing.id)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.displayName}
                  </option>
                ))}
            </select>
            <p className="text-[11px] text-ink-muted mt-1">
              Child units at this level must belong to a parent unit at the selected level.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Optional purpose or scope description"
              className={inputClass}
            />
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border-subtle">
            <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={form.isRequired}
                onChange={(e) => setForm({ ...form, isRequired: e.target.checked })}
                className="rounded border-stone-300"
              />
              Mark as required in forms
            </label>
            <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={form.showInEmployeeForm}
                onChange={(e) => setForm({ ...form, showInEmployeeForm: e.target.checked })}
                className="rounded border-stone-300"
              />
              Show in employee assignment forms
            </label>
            <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={form.showInReports}
                onChange={(e) => setForm({ ...form, showInReports: e.target.checked })}
                className="rounded border-stone-300"
              />
              Include in hierarchy analytics & reports
            </label>
            <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="rounded border-stone-300"
              />
              Active (available for new units)
            </label>
          </div>

          <div className="pt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setDrawerOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClass}>
              {saving ? "Saving..." : editing ? "Save Changes" : "Create Level"}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
