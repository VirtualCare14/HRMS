import React, { useEffect, useState } from "react";
import { Building2, Globe, KeyRound, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useAuth, type TenantSummary } from "../context/AuthContext.tsx";
import { BrandLogoMark, WorkforceOrbitCard } from "../components/auth/WorkforceShowcase.tsx";

export const LoginPage: React.FC = () => {
  const { loginWithCredentials, loginWithGoogle } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const [loginMethod, setLoginMethod] = useState<"workspace_code" | "subdomain">("workspace_code");
  const [workspaceCode, setWorkspaceCode] = useState(import.meta.env.DEV ? "STRATA" : "");
  const [subdomain, setSubdomain] = useState(import.meta.env.DEV ? "strata" : "");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<TenantSummary[]>([]);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupForm, setSetupForm] = useState({
    companyName: "",
    workspaceCode: "",
    subdomain: "",
    fullName: "",
    email: "",
    password: "",
  });

  useEffect(() => {
    fetch("/api/auth/setup-status")
      .then((r) => r.json())
      .then((d) => setNeedsSetup(Boolean(d.needsSetup)))
      .catch(() => {});
    if (!import.meta.env.DEV) return;
    fetch("/api/auth/workspaces")
      .then((r) => r.json())
      .then((d) => setWorkspaces(d.workspaces || []))
      .catch(() => {});
  }, []);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setupForm),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Workspace setup failed");
      }
      setNeedsSetup(false);
      await loginWithCredentials({
        loginMethod: "workspace_code",
        workspaceCode: data.workspaceCode,
        identifier: data.email,
        password: setupForm.password,
      });
    } catch (err: any) {
      setError(err.message || "Unable to complete workspace setup");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await loginWithCredentials({
        loginMethod,
        workspaceCode: loginMethod === "workspace_code" ? workspaceCode : undefined,
        subdomain: loginMethod === "subdomain" ? subdomain : undefined,
        identifier,
        password,
      });
    } catch (err: any) {
      setError(err.message || "Unable to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (code: string, email: string) => {
    if (!import.meta.env.DEV) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await loginWithCredentials({
        loginMethod: "workspace_code",
        workspaceCode: code,
        identifier: email,
        password: "Demo@2026",
      });
    } catch (err: any) {
      setError(err.message || "Demo sign-in failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err: any) {
      setError(err.message || "Google sign-in failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="min-h-screen lg:h-screen w-full grid grid-cols-1 lg:grid-cols-12 overflow-x-hidden lg:overflow-hidden bg-surface"
    >
      {/* Left Full-Height Auth Panel */}
      <div
        className={`relative ${
          import.meta.env.DEV ? "lg:col-span-7" : "lg:col-span-12"
        } flex flex-col justify-center px-6 sm:px-12 lg:px-14 xl:px-20 py-6 bg-gradient-to-br from-[#FFFBF7] via-[#FAFAF9] to-[#FFF7ED] overflow-y-auto`}
      >
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-28 w-80 h-80 rounded-full bg-orange-400/15 blur-3xl"
          animate={prefersReducedMotion ? undefined : { x: [0, 24, 0], y: [0, 16, 0] }}
          transition={
            prefersReducedMotion ? undefined : { duration: 12, repeat: Infinity, ease: "easeInOut" }
          }
        />
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-amber-400/15 blur-3xl"
          animate={prefersReducedMotion ? undefined : { x: [0, -20, 0], y: [0, -16, 0] }}
          transition={
            prefersReducedMotion ? undefined : { duration: 14, repeat: Infinity, ease: "easeInOut" }
          }
        />

        <div className="relative z-10 w-full max-w-xl mx-auto">
          <BrandLogoMark />

          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink text-balance">
            {needsSetup
              ? "Set up your organization workspace"
              : "Sign in to your organization workspace"}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-ink-muted">
            {needsSetup
              ? "First-time production setup: create your company workspace and Super Admin account."
              : "Unified people operations, attendance, shift rosters, and leave workflows."}
          </p>

          <div className="mt-4">
            <WorkforceOrbitCard />
          </div>

          {needsSetup ? (
            <form onSubmit={handleSetupSubmit} className="mt-4 space-y-3">
              {error && (
                <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {error}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Company Name</label>
                <input
                  type="text"
                  required
                  value={setupForm.companyName}
                  onChange={(e) => setSetupForm({ ...setupForm, companyName: e.target.value })}
                  placeholder="Orange Virtual Connect"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">Workspace Code</label>
                  <input
                    type="text"
                    required
                    value={setupForm.workspaceCode}
                    onChange={(e) =>
                      setSetupForm({ ...setupForm, workspaceCode: e.target.value.toUpperCase() })
                    }
                    placeholder="OVC"
                    className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">Subdomain</label>
                  <input
                    type="text"
                    required
                    value={setupForm.subdomain}
                    onChange={(e) =>
                      setSetupForm({ ...setupForm, subdomain: e.target.value.toLowerCase() })
                    }
                    placeholder="orangevc"
                    className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Admin Full Name</label>
                <input
                  type="text"
                  required
                  value={setupForm.fullName}
                  onChange={(e) => setSetupForm({ ...setupForm, fullName: e.target.value })}
                  placeholder="Admin Name"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">Admin Email</label>
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={setupForm.email}
                  onChange={(e) => setSetupForm({ ...setupForm, email: e.target.value })}
                  placeholder="admin@company.com"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Admin Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={setupForm.password}
                  onChange={(e) => setSetupForm({ ...setupForm, password: e.target.value })}
                  placeholder="Create a strong password"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="btn-shine w-full py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:brightness-110 disabled:opacity-60 rounded-xl shadow-[0_8px_18px_-4px_rgba(234,88,12,0.5)] transition-all"
              >
                {submitting ? "Creating Workspace..." : "Create Workspace & Sign In"}
              </button>
            </form>
          ) : (
            <>
          {/* Method Switcher */}
          <div className="mt-4 inline-flex p-1 bg-surface-subtle rounded-xl border border-border-subtle">
            <button
              type="button"
              onClick={() => setLoginMethod("workspace_code")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
                loginMethod === "workspace_code"
                  ? "bg-primary text-white shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Workspace Code
            </button>
            <button
              type="button"
              onClick={() => setLoginMethod("subdomain")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
                loginMethod === "subdomain"
                  ? "bg-primary text-white shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Subdomain Login
            </button>
          </div>

          {error && (
            <div className="mt-4 px-3.5 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
            {loginMethod === "workspace_code" ? (
              <div>
                <label className="block text-xs font-medium text-ink mb-1.5">
                  Workspace Code
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={workspaceCode}
                    onChange={(e) => setWorkspaceCode(e.target.value.toUpperCase())}
                    placeholder="STRATA"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary font-mono uppercase transition-colors"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-ink mb-1.5">
                  Organization Subdomain
                </label>
                <div className="flex items-center">
                  <div className="relative flex-1">
                    <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      value={subdomain}
                      onChange={(e) => setSubdomain(e.target.value.toLowerCase())}
                      placeholder="strata"
                      className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-border-subtle rounded-l-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
                    />
                  </div>
                  <span className="px-3 py-2 text-xs text-ink-muted bg-surface-subtle border border-l-0 border-border-subtle rounded-r-lg font-mono">
                    .hrms.com
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-ink mb-1.5">
                Work Email or Mobile Number
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={import.meta.env.DEV ? "admin@strata.demo" : "name@company.com"}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-border-subtle rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-shine w-full py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:brightness-110 disabled:opacity-60 rounded-xl shadow-[0_8px_18px_-4px_rgba(234,88,12,0.5)] transition-all"
            >
              {submitting ? "Signing in..." : "Sign in to Workspace"}
            </button>
          </form>

          <div className="my-3.5 flex items-center gap-3">
            <div className="h-px flex-1 bg-border-subtle" />
            <span className="text-xs text-slate-400">or continue with SSO</span>
            <div className="h-px flex-1 bg-border-subtle" />
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogle}
            className="w-full py-2.5 px-4 text-sm font-medium text-ink bg-surface border border-border-subtle hover:bg-surface-subtle hover:border-stone-300 rounded-lg transition-all flex items-center justify-center gap-2.5"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            Sign in with Google
          </button>
            </>
          )}
        </div>
      </div>

      {/* Right Full-Height Demo Accounts Panel (Development Only) */}
      {import.meta.env.DEV && (
        <div className="lg:col-span-5 bg-gradient-to-br from-[#FFF7ED] via-[#FFFBF7] to-[#FEF3C7]/45 text-stone-900 border-t lg:border-t-0 lg:border-l border-orange-200/70 px-6 sm:px-8 lg:px-10 py-6 flex flex-col justify-between overflow-y-auto">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-stone-900">
              <div className="w-6 h-6 rounded-md bg-orange-100 border border-orange-200 text-orange-600 flex items-center justify-center">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <span>Demo Workspaces & Role Previews</span>
            </div>
            <p className="mt-2 text-xs text-stone-600 leading-relaxed">
              Launch any seeded role to inspect tenant isolation, RBAC matrices, and live HR
              workflows. Demo password:{" "}
              <span className="font-mono font-semibold text-orange-600">Demo@2026</span>
            </p>

            <div className="mt-4 space-y-2.5">
              {[
                {
                  role: "Organization Admin / HR",
                  name: "Claire Lin",
                  email: "admin@strata.demo",
                  code: "STRATA",
                  badge: "bg-orange-100 text-orange-700 border border-orange-200",
                  note: "Full tenant HR, attendance, shifts & RBAC",
                },
                {
                  role: "Department Manager",
                  name: "Rohan Mehta",
                  email: "manager@strata.demo",
                  code: "STRATA",
                  badge: "bg-stone-100 text-stone-700 border border-stone-200",
                  note: "Team dashboard, approvals & roster scope",
                },
                {
                  role: "Employee (ESS)",
                  name: "Amara Okafor",
                  email: "employee@strata.demo",
                  code: "STRATA",
                  badge: "bg-stone-100 text-stone-700 border border-stone-200",
                  note: "Clock-in/out, leave & personal workspace",
                },
                {
                  role: "Super Admin",
                  name: "Elena Vance",
                  email: "superadmin@stratahr.io",
                  code: "STRATA",
                  badge: "bg-teal-50 text-teal-700 border border-teal-200",
                  note: "Cross-tenant platform switcher & oversight",
                },
                {
                  role: "Isolated Tenant #2",
                  name: "Daniel Tan",
                  email: "admin@meridian.demo",
                  code: "MERIDIAN",
                  badge: "bg-amber-100 text-amber-800 border border-amber-200",
                  note: "Separate Meridian Logistics data silo",
                },
              ].map((acct, idx) => (
                <motion.button
                  key={acct.email}
                  type="button"
                  disabled={submitting}
                  initial={prefersReducedMotion ? false : { opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.32,
                    delay: prefersReducedMotion ? 0 : 0.08 + idx * 0.06,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={prefersReducedMotion ? undefined : { x: 3 }}
                  onClick={() => handleDemoLogin(acct.code, acct.email)}
                  className="w-full text-left p-3 bg-white/90 border border-stone-200/90 hover:border-orange-400 hover:bg-white rounded-xl shadow-[0_1px_2px_rgba(28,25,23,0.04)] hover:shadow-[0_6px_16px_-4px_rgba(234,88,12,0.14)] transition-all group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-stone-900 group-hover:text-orange-600 transition-colors">
                      {acct.role}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${acct.badge}`}
                    >
                      {acct.code}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-stone-700">
                    {acct.name} · <span className="font-mono text-[11px] text-stone-500">{acct.email}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-stone-500">{acct.note}</div>
                </motion.button>
              ))}
            </div>
          </div>

          {workspaces.length > 0 && (
            <div className="mt-4 pt-3.5 border-t border-orange-200/70 text-[11px] text-stone-600 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-orange-500" />
                <span>Tenants: {workspaces.map((w) => w.workspaceCode).join(" · ")}</span>
              </span>
              <Sparkles className="w-3.5 h-3.5 text-orange-500" />
            </div>
          )}
        </div>
      )}
      </motion.div>
  );
};
