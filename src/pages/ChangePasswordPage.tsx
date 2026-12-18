import React, { useMemo, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Lock, LogOut, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { BrandLogoMark } from "../components/auth/WorkforceShowcase.tsx";

export const ChangePasswordPage: React.FC = () => {
  const { user, changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const checks = useMemo(
    () => [
      { label: "At least 8 characters", ok: newPassword.length >= 8 },
      { label: "One uppercase letter (A-Z)", ok: /[A-Z]/.test(newPassword) },
      { label: "One lowercase letter (a-z)", ok: /[a-z]/.test(newPassword) },
      { label: "One number (0-9)", ok: /[0-9]/.test(newPassword) },
      { label: "One special character", ok: /[^A-Za-z0-9]/.test(newPassword) },
      {
        label: "Matches confirmation",
        ok: newPassword.length > 0 && newPassword === confirmPassword,
      },
    ],
    [confirmPassword, newPassword]
  );

  const allPassed = checks.every((c) => c.ok) && currentPassword.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      setSuccessMsg("Password updated successfully. Loading your workspace...");
    } catch (err: any) {
      setError(err.message || "Unable to change password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#FFFBF7] via-[#FAFAF9] to-[#FFF7ED] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-surface border border-border-subtle rounded-2xl shadow-xl p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between">
          <BrandLogoMark />
          <button
            type="button"
            onClick={logout}
            className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>

        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
            <ShieldAlert className="w-3.5 h-3.5" />
            Mandatory First-Login Password Update
          </div>
          <h1 className="mt-3 text-xl font-bold text-ink">Set your permanent password</h1>
          <p className="mt-1 text-xs text-ink-muted">
            Signed in as <span className="font-mono text-ink">{user?.email}</span> ({user?.tenantName}).
            You must update your temporary password before accessing the workspace.
          </p>
        </div>

        {error && (
          <div className="px-3 py-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="px-3 py-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">
              Current (Temporary) Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type={showCurrent ? "text" : "password"}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter temporary password"
                className="w-full pl-9 pr-9 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-ink"
                aria-label="Toggle current password visibility"
              >
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink mb-1">New Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type={showNew ? "text" : "password"}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Create strong password"
                className="w-full pl-9 pr-9 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-ink"
                aria-label="Toggle new password visibility"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink mb-1">Confirm New Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type={showConfirm ? "text" : "password"}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full pl-9 pr-9 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-ink"
                aria-label="Toggle confirm password visibility"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle grid grid-cols-2 gap-1.5">
            {checks.map((c) => (
              <div
                key={c.label}
                className={`text-[11px] flex items-center gap-1.5 ${
                  c.ok ? "text-emerald-700 font-medium" : "text-ink-muted"
                }`}
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    c.ok ? "text-emerald-600" : "text-stone-300"
                  }`}
                />
                <span>{c.label}</span>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={submitting || !allPassed}
            className="btn-shine w-full py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:brightness-110 disabled:opacity-50 rounded-xl shadow-[0_8px_18px_-4px_rgba(234,88,12,0.5)] transition-all"
          >
            {submitting ? "Updating Password..." : "Update Password & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
};
