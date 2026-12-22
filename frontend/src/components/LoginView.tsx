"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Loader2,
  Lock,
  Network,
  ShieldCheck,
  User,
  WifiOff,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { getApiBaseUrl } from "@/lib/api";

const DEMO_ACCOUNTS = [
  { label: "Admin", username: "admin", password: "password123", role: "Full Access" },
  { label: "Operator", username: "operator", password: "password123", role: "Ops + Create" },
  { label: "Viewer", username: "viewer", password: "password123", role: "Read-only" },
];

export function LoginView() {
  const { loginWithApi, enterOfflineDemoMode } = useGunode();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("password123");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await loginWithApi(username.trim(), password);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Invalid username or password.");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-600/25">
            <Network className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Sign in to Gunode
          </h1>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Username
            </label>
            <div className="relative mt-1">
              <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Password
            </label>
            <div className="relative mt-1">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-3 pl-9 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                Sign In
              </>
            )}
          </button>

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-400">
              Quick fill (password: <code className="font-mono">password123</code>)
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.label}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword(acc.password);
                    setError(null);
                  }}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-2 py-2 text-left transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-indigo-500/50"
                >
                  <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                    @{acc.username}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-tight text-slate-400">
                    {acc.role}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
          <span className="font-mono">{getApiBaseUrl()}</span>
          <button
            type="button"
            onClick={enterOfflineDemoMode}
            className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
          >
            <WifiOff className="h-3 w-3" />
            Offline Demo
          </button>
        </div>
      </div>
    </div>
  );
}
