import React, { useState } from "react";
import { Lock, Mail } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useAuth } from "../context/AuthContext.tsx";
import { BrandLogoMark, WorkforceOrbitCard } from "../components/auth/WorkforceShowcase.tsx";

export const LoginPage: React.FC = () => {
  const { loginWithCredentials, loginWithGoogle } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await loginWithCredentials({
        identifier: identifier.trim(),
        password,
      });
    } catch (err: any) {
      setError(err.message || "Unable to sign in");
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
      <div className="relative lg:col-span-12 flex flex-col justify-center px-6 sm:px-12 py-10 bg-canvas overflow-y-auto">
        <div className="relative z-10 w-full max-w-lg mx-auto bg-surface border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-sm">
          <BrandLogoMark />

          <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink text-balance">
            Sign in to StrataHR
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            Enter your work email or mobile number to open your workspace.
          </p>

          <div className="mt-4">
            <WorkforceOrbitCard />
          </div>

          {error && (
            <div className="mt-3 px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">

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
                  placeholder="name@company.com"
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
              {submitting ? "Signing in..." : "Sign in"}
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
        </div>
      </div>
    </motion.div>
  );
};
