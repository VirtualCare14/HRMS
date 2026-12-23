import React, { useEffect, useMemo, useState } from "react";
import { Layers } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import { inputClass } from "../ui/Primitives.tsx";

export interface OrgLevelOption {
  id: number;
  levelName: string;
  displayName: string;
  pluralName: string;
  displayOrder: number;
  parentLevelId: number | null;
  isRequired: boolean;
  isActive: boolean;
  showInEmployeeForm: boolean;
  showInReports: boolean;
}

export interface OrgUnitOption {
  id: number;
  levelId: number;
  parentUnitId: number | null;
  unitName: string;
  unitCode: string;
  status: "active" | "inactive";
  path?: Array<{ unitId: number; unitName: string; levelId: number; displayName: string }>;
}

interface DynamicOrgUnitSelectProps {
  value: string | number | null | undefined;
  onChange: (unitId: number | null, pathText?: string) => void;
  onlyEmployeeFormLevels?: boolean;
  allowClear?: boolean;
  labelPrefix?: string;
  compact?: boolean;
}

/**
 * Reusable cascading dynamic organizational unit selector.
 * Adapts automatically to ANY tenant-defined hierarchy depth (1, 2, 3, 4, 5+ levels).
 * Clears invalid child selections whenever a parent changes and allows intermediate-level assignment.
 */
export const DynamicOrgUnitSelect: React.FC<DynamicOrgUnitSelectProps> = ({
  value,
  onChange,
  onlyEmployeeFormLevels = true,
  allowClear = true,
  labelPrefix,
  compact = false,
}) => {
  const { apiFetch } = useAuth();
  const [levels, setLevels] = useState<OrgLevelOption[]>([]);
  const [units, setUnits] = useState<OrgUnitOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedByLevel, setSelectedByLevel] = useState<Record<number, number | null>>({});

  useEffect(() => {
    let alive = true;
    setLoading(true);
    apiFetch<{ levels: OrgLevelOption[]; units: OrgUnitOption[] }>("/api/org-hierarchy/units?status=active")
      .then((res) => {
        if (!alive) return;
        setLevels(res.levels || []);
        setUnits(res.units || []);
      })
      .catch(() => {
        if (!alive) return;
        setLevels([]);
        setUnits([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [apiFetch]);

  const orderedLevels = useMemo(() => {
    const active = levels.filter((l) => l.isActive && (!onlyEmployeeFormLevels || l.showInEmployeeForm));
    // Order topologically from roots to leaves, falling back to displayOrder
    const byId = new Map(active.map((l) => [l.id, l]));
    const depthOf = (lvl: OrgLevelOption, seen = new Set<number>()): number => {
      if (lvl.parentLevelId === null || !byId.has(lvl.parentLevelId)) return 0;
      if (seen.has(lvl.id)) return 0;
      seen.add(lvl.id);
      return 1 + depthOf(byId.get(lvl.parentLevelId)!, seen);
    };
    return [...active].sort((a, b) => {
      const da = depthOf(a);
      const db = depthOf(b);
      if (da !== db) return da - db;
      return a.displayOrder - b.displayOrder || a.id - b.id;
    });
  }, [levels, onlyEmployeeFormLevels]);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  // Hydrate cascading dropdown values when external value changes
  useEffect(() => {
    const numericId = value ? Number(value) : null;
    if (!numericId || !unitById.has(numericId)) {
      if (!numericId) setSelectedByLevel({});
      return;
    }
    const next: Record<number, number | null> = {};
    let cursor: OrgUnitOption | undefined = unitById.get(numericId);
    const seen = new Set<number>();
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      next[cursor.levelId] = cursor.id;
      cursor = cursor.parentUnitId ? unitById.get(cursor.parentUnitId) : undefined;
    }
    setSelectedByLevel(next);
  }, [value, unitById]);

  const handleSelectLevel = (levelIdx: number, rawVal: string) => {
    const level = orderedLevels[levelIdx];
    const pickedId = rawVal ? Number(rawVal) : null;

    // Clear all descendant levels whenever a parent changes
    const next: Record<number, number | null> = {};
    for (let i = 0; i < levelIdx; i++) {
      next[orderedLevels[i].id] = selectedByLevel[orderedLevels[i].id] ?? null;
    }
    if (pickedId) {
      next[level.id] = pickedId;
    }
    setSelectedByLevel(next);

    // Emit the deepest selected unit (supports intermediate-level assignment!)
    let deepest: number | null = null;
    for (let i = orderedLevels.length - 1; i >= 0; i--) {
      const candidate = next[orderedLevels[i].id];
      if (candidate) {
        deepest = candidate;
        break;
      }
    }
    const pathNames: string[] = [];
    for (const lvl of orderedLevels) {
      const uid = next[lvl.id];
      if (uid && unitById.has(uid)) {
        pathNames.push(unitById.get(uid)!.unitName);
      }
    }
    onChange(deepest, pathNames.join(" / "));
  };

  if (loading) {
    return (
      <div className="text-xs text-ink-muted py-2">
        Loading organization hierarchy levels...
      </div>
    );
  }

  if (orderedLevels.length === 0) {
    return null;
  }

  const selectedPathText = orderedLevels
    .map((lvl) => {
      const uid = selectedByLevel[lvl.id];
      return uid ? unitById.get(uid)?.unitName : null;
    })
    .filter(Boolean)
    .join(" / ");

  return (
    <div className={compact ? "space-y-2" : "space-y-2.5"}>
      {labelPrefix && (
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
          <Layers className="w-3.5 h-3.5 text-primary" />
          <span>{labelPrefix}</span>
        </div>
      )}
      <div className={`grid grid-cols-1 ${orderedLevels.length > 1 ? "sm:grid-cols-2" : ""} gap-2.5`}>
        {orderedLevels.map((lvl, idx) => {
          const parentLevelId = lvl.parentLevelId;
          const parentSelectedUnitId =
            parentLevelId !== null ? selectedByLevel[parentLevelId] ?? null : null;

          const options = units.filter((u) => {
            if (u.levelId !== lvl.id) return false;
            if (parentLevelId !== null) {
              return parentSelectedUnitId !== null && u.parentUnitId === parentSelectedUnitId;
            }
            return u.parentUnitId === null;
          });

          const disabled = parentLevelId !== null && !parentSelectedUnitId;
          const currentVal = selectedByLevel[lvl.id] ?? "";

          return (
            <div key={lvl.id}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {lvl.displayName}{" "}
                {lvl.isRequired ? (
                  <span className="text-rose-500">*</span>
                ) : (
                  <span className="text-[11px] font-normal text-ink-muted">(Optional)</span>
                )}
              </label>
              <select
                value={currentVal}
                disabled={disabled}
                onChange={(e) => handleSelectLevel(idx, e.target.value)}
                className={`${inputClass} disabled:bg-surface-subtle disabled:text-ink-muted`}
              >
                {allowClear && (
                  <option value="">
                    {disabled
                      ? `Select parent level first`
                      : `Select ${lvl.displayName.toLowerCase()}`}
                  </option>
                )}
                {options.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unitName} ({u.unitCode})
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
      {selectedPathText && (
        <p className="text-[11px] text-ink-muted">
          Assigned Path: <span className="font-medium text-ink">{selectedPathText}</span>
        </p>
      )}
    </div>
  );
};
