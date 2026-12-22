"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Users,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { formatTimestamp } from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import { ImportRemoteDevicesModal } from "@/components/monitoring/ImportRemoteDevicesModal";
import { UserManagementPanel } from "@/components/UserManagementPanel";
import type { AuditLog } from "@/types/network";

const ACTION_LABELS: Record<
  AuditLog["action"],
  { label: string; style: string }
> = {
  reveal_password: {
    label: "Reveal Password",
    style:
      "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300",
  },
  copy_password: {
    label: "Copy Password",
    style:
      "bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300",
  },
  create_credential: {
    label: "Add Credential",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  delete_credential: {
    label: "Delete Credential",
    style:
      "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300",
  },
  create_site: {
    label: "Add Site",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  update_site: {
    label: "Edit Site",
    style:
      "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300",
  },
  delete_site: {
    label: "Delete Site",
    style:
      "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300",
  },
  create_user: {
    label: "Create User",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  update_user: {
    label: "Edit User",
    style:
      "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300",
  },
  delete_user: {
    label: "Delete User",
    style:
      "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300",
  },
  create_device: {
    label: "Add Device",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  update_device: {
    label: "Update Device",
    style:
      "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300",
  },
  delete_device: {
    label: "Delete Device",
    style:
      "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300",
  },
  allocate_ip: {
    label: "Allocate IP",
    style:
      "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300",
  },
  release_ip: {
    label: "Release IP",
    style:
      "bg-slate-100 text-slate-700 ring-slate-600/20 dark:bg-slate-800 dark:text-slate-300",
  },
  save_topology: {
    label: "Save Topology",
    style:
      "bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300",
  },
  create_topology: {
    label: "Create Topology",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  delete_topology: {
    label: "Delete Topology",
    style:
      "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300",
  },
  librenms_sync: {
    label: "Status Sync",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
};

export default function SettingsPage() {
  const {
    hydrated,
    dataMode,
    logout,
    librenms,
    updateLibreNmsSettings,
    testLibreNmsConnection,
    triggerLibreNmsSync,
    isSyncingLibreNms,
    users,
    activeUser,
    setActiveUserId,
    auditLogs,
    isAdmin,
    canViewUsers,
    resetDemoData,
  } = useGunode();

  const [activeTab, setActiveTab] = useState<"sync" | "users" | "audit">(
    "sync"
  );

  const [baseUrlDraft, setBaseUrlDraft] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [intervalDraft, setIntervalDraft] = useState<1 | 2 | 5 | null>(null);
  const [verifySslDraft, setVerifySslDraft] = useState<boolean | null>(null);
  const [savingPoller, setSavingPoller] = useState(false);
  const [testingPoller, setTestingPoller] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const baseUrl = baseUrlDraft ?? librenms.baseUrl;
  const intervalMin = intervalDraft ?? librenms.syncIntervalMinutes;
  const verifySsl = verifySslDraft ?? (librenms.verifySsl ?? true);

  const [auditFilter, setAuditFilter] = useState<"all" | "credentials">("all");

  const effectiveTab = useMemo(() => {
    if (activeTab === "users" && !canViewUsers) return "sync";
    if (activeTab === "audit" && !isAdmin) return "sync";
    return activeTab;
  }, [activeTab, canViewUsers, isAdmin]);

  const filteredLogs = useMemo(() => {
    if (auditFilter === "credentials") {
      return auditLogs.filter((l) => l.targetType === "Credential");
    }
    return auditLogs;
  }, [auditLogs, auditFilter]);

  const handleSavePoller = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPoller(true);
    setTestResult(null);
    const res = await updateLibreNmsSettings({
      baseUrl: baseUrl.trim(),
      apiToken: tokenInput.trim() || undefined,
      syncIntervalMinutes: intervalMin,
      verifySsl,
      apiTokenMasked: tokenInput.trim()
        ? `••••••••••••${tokenInput.trim().slice(-4)}`
        : librenms.apiTokenMasked,
    });
    setSavingPoller(false);
    if (res.ok) {
      setTokenInput("");
      setBaseUrlDraft(null);
      setIntervalDraft(null);
      setVerifySslDraft(null);
    }
  };

  const handleTestPoller = async () => {
    setTestingPoller(true);
    setTestResult(null);
    const res = await testLibreNmsConnection({
      baseUrl: baseUrl.trim() || undefined,
      apiToken: tokenInput.trim() || undefined,
      verifySsl,
    });
    setTestingPoller(false);
    setTestResult({ ok: res.ok, message: res.message });
  };

  if (!hydrated) {
    return (
      <div className="h-96 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          Settings & Logs
        </h1>

        <button
          type="button"
          onClick={resetDemoData}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {dataMode === "api" ? "Refresh Data" : "Reset Demo"}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setActiveTab("sync")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            effectiveTab === "sync"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <Activity className="h-4 w-4" />
          Monitoring Sync
        </button>

        {canViewUsers && (
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              effectiveTab === "users"
                ? "bg-indigo-600 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <Users className="h-4 w-4" />
            Users ({users.length})
          </button>
        )}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              effectiveTab === "audit"
                ? "bg-indigo-600 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Audit Log ({auditLogs.length})
          </button>
        )}
      </div>

      {/* TAB 1: Monitoring Sync */}
      {effectiveTab === "sync" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                <Shield className="h-4 w-4" />
              </div>
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  {activeUser.name}{" "}
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                    (@{activeUser.username})
                  </span>
                </p>
                <p className="mt-0.5 text-slate-500">
                  Role: <strong className="uppercase">{activeUser.role}</strong>
                </p>
              </div>
            </div>
            {dataMode === "api" ? (
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Switch Account / Sign Out
              </button>
            ) : (
              <select
                value={activeUser.id}
                onChange={(e) => setActiveUserId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    @{u.username} ({u.role.toUpperCase()})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleSavePoller}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Poller API Endpoint
                  </h2>
                  <InfoTooltip text="Backend background scheduler polls this endpoint; API token is never exposed to the browser." />
                </div>
                {librenms.lastSyncOk === false ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/15 dark:text-red-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Error
                  </span>
                ) : librenms.connected ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Not Configured
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    API Base URL
                  </label>
                  <span className="font-mono text-[10px] text-slate-400">
                    /api/v0 auto-appended
                  </span>
                </div>
                <input
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrlDraft(e.target.value)}
                  placeholder="http://10.43.11.85:8732/api/v0"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  API Token ({librenms.apiTokenMasked})
                </label>
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste API token (leave blank to keep existing)"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Sync Interval
                  </label>
                  <select
                    value={intervalMin}
                    onChange={(e) =>
                      setIntervalDraft(Number(e.target.value) as 1 | 2 | 5)
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={1}>Every 1 minute</option>
                    <option value={2}>Every 2 minutes</option>
                    <option value={5}>Every 5 minutes</option>
                  </select>
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={verifySsl}
                      onChange={(e) => setVerifySslDraft(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Verify SSL certificate
                  </label>
                </div>
              </div>

              {testResult && (
                <div
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                    testResult.ok
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTestPoller()}
                    disabled={testingPoller || !canViewUsers}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Activity
                      className={`h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 ${
                        testingPoller ? "animate-pulse" : ""
                      }`}
                    />
                    {testingPoller ? "Testing..." : "Test Connection"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void triggerLibreNmsSync()}
                    disabled={isSyncingLibreNms || !canViewUsers}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 ${
                        isSyncingLibreNms ? "animate-spin" : ""
                      }`}
                    />
                    Sync Now
                  </button>

                  {dataMode === "api" && (
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      disabled={!canViewUsers}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Import Devices
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!isAdmin || savingPoller}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingPoller ? "Saving..." : "Save"}
                </button>
              </div>
            </form>

            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Sync Status
              </h3>
              <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                <div className="flex justify-between gap-2 py-2.5">
                  <dt className="shrink-0 text-slate-500">Endpoint</dt>
                  <dd className="truncate font-mono font-medium text-slate-800 dark:text-slate-200">
                    {(librenms.apiBaseUrl ?? librenms.baseUrl) || "—"}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Last Sync</dt>
                  <dd className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    {formatTimestamp(librenms.lastSyncAt)}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Schedule</dt>
                  <dd className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Every {librenms.syncIntervalMinutes}m
                  </dd>
                </div>
                {librenms.lastSyncMessage && (
                  <div className="py-2.5">
                    <dt className="text-slate-500">Last Result</dt>
                    <dd
                      className={`mt-1 text-xs font-medium ${
                        librenms.lastSyncOk === false
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {librenms.lastSyncMessage}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Users (Admin: Full CRUD, Operator: Create Only, Viewer: Hidden) */}
      {effectiveTab === "users" && canViewUsers && <UserManagementPanel />}

      {/* TAB 3: Audit Log (Admin Only) */}
      {effectiveTab === "audit" && isAdmin && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Audit Log
              </h2>
              <InfoTooltip text="Immutable trail of password reveals, IP allocations, user changes, and topology updates." />
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setAuditFilter("all")}
                className={`rounded-lg px-2.5 py-1 font-semibold ${
                  auditFilter === "all"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                All ({auditLogs.length})
              </button>
              <button
                type="button"
                onClick={() => setAuditFilter("credentials")}
                className={`rounded-lg px-2.5 py-1 font-semibold ${
                  auditFilter === "credentials"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                Credentials
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                  <th className="px-5 py-3">Time</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-5 py-3 text-right">Client IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-10 text-center text-xs text-slate-400"
                    >
                      No audit records yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    const badge = ACTION_LABELS[log.action] ?? {
                      label: log.action,
                      style:
                        "bg-slate-100 text-slate-700 ring-slate-600/20 dark:bg-slate-800 dark:text-slate-300",
                    };
                    return (
                      <tr key={log.id}>
                        <td className="px-5 py-3 font-mono text-[11px] text-slate-500">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {log.userName}
                          </span>
                          <span className="ml-1.5 text-[10px] uppercase text-slate-400">
                            ({log.userRole})
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${badge.style}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700 dark:text-slate-300">
                          {log.targetName}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-slate-500">
                          {log.ipAddress}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ImportRemoteDevicesModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
}
