"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Bell,
  CheckCircle2,
  ClipboardList,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  Users,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { formatTimestamp } from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import { UserManagementPanel } from "@/components/UserManagementPanel";
import type { AuditLog, WhatsAppProvider } from "@/types/network";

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
    label: "Monitoring Poll",
    style:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
};

export default function SettingsPage() {
  const {
    hydrated,
    dataMode,
    logout,
    librenms: mon,
    updateLibreNmsSettings,
    triggerLibreNmsSync,
    testEmailNotification,
    testWhatsAppNotification,
    isSyncingLibreNms,
    users,
    activeUser,
    setActiveUserId,
    auditLogs,
    isAdmin,
    canViewUsers,
    resetDemoData,
  } = useGunode();

  const [activeTab, setActiveTab] = useState<
    "monitoring" | "notifications" | "users" | "audit"
  >("monitoring");

  // Native Poller drafts
  const [intervalDraft, setIntervalDraft] = useState<1 | 2 | 5 | null>(null);
  const [snmpCommunityInput, setSnmpCommunityInput] = useState("");
  const [snmpPortDraft, setSnmpPortDraft] = useState<string | null>(null);
  const [pingTimeoutDraft, setPingTimeoutDraft] = useState<string | null>(null);
  const [downThresholdDraft, setDownThresholdDraft] = useState<string | null>(null);
  const [latencyWarnDraft, setLatencyWarnDraft] = useState<string | null>(null);
  const [cpuWarnDraft, setCpuWarnDraft] = useState<string | null>(null);
  const [cpuCritDraft, setCpuCritDraft] = useState<string | null>(null);
  const [memWarnDraft, setMemWarnDraft] = useState<string | null>(null);
  const [memCritDraft, setMemCritDraft] = useState<string | null>(null);
  const [retentionDraft, setRetentionDraft] = useState<string | null>(null);
  const [savingPoller, setSavingPoller] = useState(false);

  // Alert Notifications drafts (Email SMTP + WhatsApp)
  const [emailEnabledDraft, setEmailEnabledDraft] = useState<boolean | null>(null);
  const [smtpHostDraft, setSmtpHostDraft] = useState<string | null>(null);
  const [smtpPortDraft, setSmtpPortDraft] = useState<string | null>(null);
  const [smtpEncDraft, setSmtpEncDraft] = useState<"tls" | "ssl" | "none" | null>(null);
  const [smtpUserDraft, setSmtpUserDraft] = useState<string | null>(null);
  const [smtpPassInput, setSmtpPassInput] = useState("");
  const [smtpFromAddrDraft, setSmtpFromAddrDraft] = useState<string | null>(null);
  const [smtpFromNameDraft, setSmtpFromNameDraft] = useState<string | null>(null);
  const [emailRecipientsDraft, setEmailRecipientsDraft] = useState<string | null>(null);

  const [waEnabledDraft, setWaEnabledDraft] = useState<boolean | null>(null);
  const [waProviderDraft, setWaProviderDraft] = useState<WhatsAppProvider | null>(null);
  const [waUrlDraft, setWaUrlDraft] = useState<string | null>(null);
  const [waTokenInput, setWaTokenInput] = useState("");
  const [waTargetsDraft, setWaTargetsDraft] = useState<string | null>(null);
  const [waSessionDraft, setWaSessionDraft] = useState<string | null>(null);
  const [notifyRecoveryDraft, setNotifyRecoveryDraft] = useState<boolean | null>(null);

  const [savingNotif, setSavingNotif] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [auditFilter, setAuditFilter] = useState<"all" | "credentials">("all");

  // Resolved values (draft overrides live settings)
  const intervalMin = intervalDraft ?? mon.syncIntervalMinutes;
  const snmpPort = snmpPortDraft ?? String(mon.defaultSnmpPort ?? 161);
  const pingTimeout = pingTimeoutDraft ?? String(mon.pingTimeoutMs ?? 1500);
  const downThreshold = downThresholdDraft ?? String(mon.downThresholdCount ?? 2);
  const latencyWarn = latencyWarnDraft ?? String(mon.latencyWarnMs ?? 100);
  const cpuWarn = cpuWarnDraft ?? String(mon.cpuWarnPercent ?? 80);
  const cpuCrit = cpuCritDraft ?? String(mon.cpuCritPercent ?? 95);
  const memWarn = memWarnDraft ?? String(mon.memWarnPercent ?? 80);
  const memCrit = memCritDraft ?? String(mon.memCritPercent ?? 95);
  const retentionDays = retentionDraft ?? String(mon.retentionDays ?? 30);

  const emailEnabled = emailEnabledDraft ?? Boolean(mon.notifyEmailEnabled);
  const smtpHost = smtpHostDraft ?? (mon.smtpHost ?? "");
  const smtpPort = smtpPortDraft ?? String(mon.smtpPort ?? 587);
  const smtpEnc = smtpEncDraft ?? (mon.smtpEncryption ?? "tls");
  const smtpUser = smtpUserDraft ?? (mon.smtpUsername ?? "");
  const smtpFromAddr = smtpFromAddrDraft ?? (mon.smtpFromAddress ?? "");
  const smtpFromName = smtpFromNameDraft ?? (mon.smtpFromName ?? "Gunode Alerts");
  const emailRecipients = emailRecipientsDraft ?? (mon.alertEmailRecipients ?? "");

  const waEnabled = waEnabledDraft ?? Boolean(mon.notifyWhatsappEnabled);
  const waProvider = waProviderDraft ?? (mon.whatsappProvider ?? "fonnte");
  const waUrl = waUrlDraft ?? (mon.whatsappApiUrl ?? "");
  const waTargets = waTargetsDraft ?? (mon.whatsappTargets ?? "");
  const waSession = waSessionDraft ?? (mon.whatsappSession ?? "");
  const notifyRecovery = notifyRecoveryDraft ?? (mon.notifyOnRecovery ?? true);

  const effectiveTab = useMemo(() => {
    if (activeTab === "users" && !canViewUsers) return "monitoring";
    if (activeTab === "audit" && !isAdmin) return "monitoring";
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
    const res = await updateLibreNmsSettings({
      syncIntervalMinutes: intervalMin,
      defaultSnmpCommunity: snmpCommunityInput.trim() || undefined,
      defaultSnmpPort: Number(snmpPort) || 161,
      pingTimeoutMs: Number(pingTimeout) || 1500,
      downThresholdCount: Number(downThreshold) || 2,
      latencyWarnMs: Number(latencyWarn) || 100,
      cpuWarnPercent: Number(cpuWarn) || 80,
      cpuCritPercent: Number(cpuCrit) || 95,
      memWarnPercent: Number(memWarn) || 80,
      memCritPercent: Number(memCrit) || 95,
      retentionDays: Number(retentionDays) || 30,
    });
    setSavingPoller(false);
    if (res.ok) {
      setSnmpCommunityInput("");
      setIntervalDraft(null);
      setSnmpPortDraft(null);
      setPingTimeoutDraft(null);
      setDownThresholdDraft(null);
      setLatencyWarnDraft(null);
      setCpuWarnDraft(null);
      setCpuCritDraft(null);
      setMemWarnDraft(null);
      setMemCritDraft(null);
      setRetentionDraft(null);
    }
  };

  const handleSaveNotifications = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotif(true);
    setNotifFeedback(null);
    const res = await updateLibreNmsSettings({
      notifyEmailEnabled: emailEnabled,
      smtpHost: smtpHost.trim(),
      smtpPort: Number(smtpPort) || 587,
      smtpEncryption: smtpEnc,
      smtpUsername: smtpUser.trim(),
      smtpPassword: smtpPassInput.trim() || undefined,
      smtpFromAddress: smtpFromAddr.trim(),
      smtpFromName: smtpFromName.trim() || "Gunode Alerts",
      alertEmailRecipients: emailRecipients.trim(),
      notifyWhatsappEnabled: waEnabled,
      whatsappProvider: waProvider,
      whatsappApiUrl: waUrl.trim(),
      whatsappApiToken: waTokenInput.trim() || undefined,
      whatsappTargets: waTargets.trim(),
      whatsappSession: waSession.trim(),
      notifyOnRecovery: notifyRecovery,
    });
    setSavingNotif(false);
    if (res.ok) {
      setSmtpPassInput("");
      setWaTokenInput("");
      setEmailEnabledDraft(null);
      setSmtpHostDraft(null);
      setSmtpPortDraft(null);
      setSmtpEncDraft(null);
      setSmtpUserDraft(null);
      setSmtpFromAddrDraft(null);
      setSmtpFromNameDraft(null);
      setEmailRecipientsDraft(null);
      setWaEnabledDraft(null);
      setWaProviderDraft(null);
      setWaUrlDraft(null);
      setWaTargetsDraft(null);
      setWaSessionDraft(null);
      setNotifyRecoveryDraft(null);
    }
  };

  const persistEmailDraftIfNeeded = async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    const hasEmailDraft =
      emailEnabledDraft !== null ||
      smtpHostDraft !== null ||
      smtpPortDraft !== null ||
      smtpEncDraft !== null ||
      smtpUserDraft !== null ||
      smtpPassInput.trim() !== "" ||
      smtpFromAddrDraft !== null ||
      smtpFromNameDraft !== null ||
      emailRecipientsDraft !== null ||
      notifyRecoveryDraft !== null;

    if (!isAdmin || !hasEmailDraft) {
      return { ok: true };
    }

    const res = await updateLibreNmsSettings({
      notifyEmailEnabled: emailEnabled,
      smtpHost: smtpHost.trim(),
      smtpPort: Number(smtpPort) || 587,
      smtpEncryption: smtpEnc,
      smtpUsername: smtpUser.trim(),
      smtpPassword: smtpPassInput.trim() || undefined,
      smtpFromAddress: smtpFromAddr.trim(),
      smtpFromName: smtpFromName.trim() || "Gunode Alerts",
      alertEmailRecipients: emailRecipients.trim(),
      notifyOnRecovery: notifyRecovery,
    });
    if (res.ok) {
      setSmtpPassInput("");
      setEmailEnabledDraft(null);
      setSmtpHostDraft(null);
      setSmtpPortDraft(null);
      setSmtpEncDraft(null);
      setSmtpUserDraft(null);
      setSmtpFromAddrDraft(null);
      setSmtpFromNameDraft(null);
      setEmailRecipientsDraft(null);
      setNotifyRecoveryDraft(null);
    }
    return res;
  };

  const persistWaDraftIfNeeded = async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    const hasWaDraft =
      waEnabledDraft !== null ||
      waProviderDraft !== null ||
      waUrlDraft !== null ||
      waTokenInput.trim() !== "" ||
      waTargetsDraft !== null ||
      waSessionDraft !== null ||
      notifyRecoveryDraft !== null;

    if (!isAdmin || !hasWaDraft) {
      return { ok: true };
    }

    const res = await updateLibreNmsSettings({
      notifyWhatsappEnabled: waEnabled,
      whatsappProvider: waProvider,
      whatsappApiUrl: waUrl.trim(),
      whatsappApiToken: waTokenInput.trim() || undefined,
      whatsappTargets: waTargets.trim(),
      whatsappSession: waSession.trim(),
      notifyOnRecovery: notifyRecovery,
    });
    if (res.ok) {
      setWaTokenInput("");
      setWaEnabledDraft(null);
      setWaProviderDraft(null);
      setWaUrlDraft(null);
      setWaTargetsDraft(null);
      setWaSessionDraft(null);
      setNotifyRecoveryDraft(null);
    }
    return res;
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    setNotifFeedback(null);
    const saved = await persistEmailDraftIfNeeded();
    if (!saved.ok) {
      setTestingEmail(false);
      setNotifFeedback({
        ok: false,
        message: saved.error ?? "Failed to save SMTP settings before testing.",
      });
      return;
    }
    const res = await testEmailNotification(emailRecipients.trim() || undefined);
    setTestingEmail(false);
    setNotifFeedback(res);
  };

  const handleTestWa = async () => {
    setTestingWa(true);
    setNotifFeedback(null);
    const saved = await persistWaDraftIfNeeded();
    if (!saved.ok) {
      setTestingWa(false);
      setNotifFeedback({
        ok: false,
        message:
          saved.error ?? "Failed to save WhatsApp settings before testing.",
      });
      return;
    }
    const res = await testWhatsAppNotification(waTargets.trim() || undefined);
    setTestingWa(false);
    setNotifFeedback(res);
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
          onClick={() => setActiveTab("monitoring")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            effectiveTab === "monitoring"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <Activity className="h-4 w-4" />
          Native Monitoring
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("notifications")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            effectiveTab === "notifications"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <Bell className="h-4 w-4" />
          Alert Channels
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

      {/* TAB 1: Native Monitoring Engine */}
      {effectiveTab === "monitoring" && (
        <div className="space-y-4">
          {/* Active Session Bar */}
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
                    Native Poller & SNMPv2c
                  </h2>
                  <InfoTooltip text="Built-in parallel ICMP, TCP, and SNMPv2c engine. Community strings are AES-256 encrypted." />
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Native Active
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Default SNMPv2c Community (
                    {mon.defaultSnmpCommunityMasked ?? "public"})
                  </label>
                  <input
                    type="password"
                    value={snmpCommunityInput}
                    onChange={(e) => setSnmpCommunityInput(e.target.value)}
                    placeholder="Leave blank to keep existing"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Default SNMP Port
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={snmpPort}
                    onChange={(e) => setSnmpPortDraft(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Poll Interval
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

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Ping Timeout (ms)
                  </label>
                  <input
                    type="number"
                    min="500"
                    max="10000"
                    step="100"
                    value={pingTimeout}
                    onChange={(e) => setPingTimeoutDraft(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Alert Thresholds & Retention
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Down Failures
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={downThreshold}
                      onChange={(e) => setDownThresholdDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Latency Warn (ms)
                    </label>
                    <input
                      type="number"
                      min="10"
                      max="5000"
                      value={latencyWarn}
                      onChange={(e) => setLatencyWarnDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Retention (days)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={retentionDays}
                      onChange={(e) => setRetentionDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      CPU Warn / Crit (%)
                    </label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="number"
                        min="10"
                        max="99"
                        value={cpuWarn}
                        onChange={(e) => setCpuWarnDraft(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="number"
                        min="15"
                        max="100"
                        value={cpuCrit}
                        onChange={(e) => setCpuCritDraft(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Mem Warn / Crit (%)
                    </label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="number"
                        min="10"
                        max="99"
                        value={memWarn}
                        onChange={(e) => setMemWarnDraft(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="number"
                        min="15"
                        max="100"
                        value={memCrit}
                        onChange={(e) => setMemCritDraft(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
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
                  Poll All Now
                </button>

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
                Engine Status
              </h3>
              <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                <div className="flex justify-between gap-2 py-2.5">
                  <dt className="text-slate-500">Engine</dt>
                  <dd className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    Gunode Native (ICMP / TCP / SNMPv2c)
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Last Poll</dt>
                  <dd className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    {formatTimestamp(mon.lastSyncAt)}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Schedule</dt>
                  <dd className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Every {mon.syncIntervalMinutes}m
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Alert Channels</dt>
                  <dd className="flex items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        mon.notifyEmailEnabled
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                      }`}
                    >
                      Email {mon.notifyEmailEnabled ? "ON" : "OFF"}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        mon.notifyWhatsappEnabled
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                      }`}
                    >
                      WhatsApp {mon.notifyWhatsappEnabled ? "ON" : "OFF"}
                    </span>
                  </dd>
                </div>
                {mon.lastSyncMessage && (
                  <div className="py-2.5">
                    <dt className="text-slate-500">Last Result</dt>
                    <dd
                      className={`mt-1 text-xs font-medium ${
                        mon.lastSyncOk === false
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {mon.lastSyncMessage}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Alert Channels (Email SMTP + WhatsApp Chat) */}
      {effectiveTab === "notifications" && (
        <form onSubmit={handleSaveNotifications} className="space-y-5">
          {notifFeedback && (
            <div
              className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-medium ${
                notifFeedback.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300"
              }`}
            >
              {notifFeedback.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{notifFeedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Email (SMTP) Card */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Email Alerts (SMTP)
                  </h2>
                  <InfoTooltip text="Send incident & recovery alerts via your SMTP server (Gmail App Password, Office 365, or private relay)." />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={emailEnabled}
                    onChange={(e) => setEmailEnabledDraft(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Enabled
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    SMTP Host
                  </label>
                  <input
                    type="text"
                    value={smtpHost}
                    onChange={(e) => setSmtpHostDraft(e.target.value)}
                    placeholder="smtp.gmail.com"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Port
                  </label>
                  <input
                    type="number"
                    value={smtpPort}
                    onChange={(e) => setSmtpPortDraft(e.target.value)}
                    placeholder="587"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Encryption
                  </label>
                  <select
                    value={smtpEnc}
                    onChange={(e) =>
                      setSmtpEncDraft(e.target.value as "tls" | "ssl" | "none")
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="tls">STARTTLS (587)</option>
                    <option value="ssl">SSL/TLS (465)</option>
                    <option value="none">None (25)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    SMTP Username
                  </label>
                  <input
                    type="text"
                    value={smtpUser}
                    onChange={(e) => setSmtpUserDraft(e.target.value)}
                    placeholder="noc@company.com"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    SMTP Password ({mon.smtpPasswordMasked ?? "Not configured"})
                  </label>
                  <input
                    type="password"
                    value={smtpPassInput}
                    onChange={(e) => setSmtpPassInput(e.target.value)}
                    placeholder="Leave blank to keep existing"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    From Address
                  </label>
                  <input
                    type="email"
                    value={smtpFromAddr}
                    onChange={(e) => setSmtpFromAddrDraft(e.target.value)}
                    placeholder="alerts@company.com"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    From Name
                  </label>
                  <input
                    type="text"
                    value={smtpFromName}
                    onChange={(e) => setSmtpFromNameDraft(e.target.value)}
                    placeholder="Gunode Alerts"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Recipients (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={emailRecipients}
                    onChange={(e) => setEmailRecipientsDraft(e.target.value)}
                    placeholder="it-ops@company.com, noc@company.com"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={testingEmail || !canViewUsers}
                  onClick={() => void handleTestEmail()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Send className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  {testingEmail ? "Sending..." : "Send Test Email"}
                </button>
              </div>
            </div>

            {/* WhatsApp Chat Card */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    WhatsApp Chat Alerts
                  </h2>
                  <InfoTooltip text="Supports Fonnte, Wablas, self-hosted WAHA, or any custom JSON webhook." />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={waEnabled}
                    onChange={(e) => setWaEnabledDraft(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Enabled
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Provider
                  </label>
                  <select
                    value={waProvider}
                    onChange={(e) =>
                      setWaProviderDraft(e.target.value as WhatsAppProvider)
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="fonnte">Fonnte</option>
                    <option value="wablas">Wablas</option>
                    <option value="waha">WAHA (Self-hosted)</option>
                    <option value="custom">Custom HTTP Webhook</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Session (WAHA optional)
                  </label>
                  <input
                    type="text"
                    value={waSession}
                    onChange={(e) => setWaSessionDraft(e.target.value)}
                    placeholder="default"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    API URL
                  </label>
                  <input
                    type="url"
                    value={waUrl}
                    onChange={(e) => setWaUrlDraft(e.target.value)}
                    placeholder={
                      waProvider === "fonnte"
                        ? "https://api.fonnte.com/send"
                        : waProvider === "waha"
                          ? "http://10.43.11.85:3001"
                          : "https://your-gateway/api/send-message"
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    API Token ({mon.whatsappTokenMasked ?? "Not configured"})
                  </label>
                  <input
                    type="password"
                    value={waTokenInput}
                    onChange={(e) => setWaTokenInput(e.target.value)}
                    placeholder="Leave blank to keep existing"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Target Numbers / Group IDs (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={waTargets}
                    onChange={(e) => setWaTargetsDraft(e.target.value)}
                    placeholder="6281234567890, 1203630xxxx@g.us"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={testingWa || !canViewUsers}
                  onClick={() => void handleTestWa()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <Send className="h-3.5 w-3.5" />
                  {testingWa ? "Sending..." : "Send Test WhatsApp"}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={notifyRecovery}
                onChange={(e) => setNotifyRecoveryDraft(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Send recovery notification when an alert resolves
            </label>

            <button
              type="submit"
              disabled={!isAdmin || savingNotif}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              {savingNotif ? "Saving..." : "Save Alert Channels"}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Users */}
      {effectiveTab === "users" && canViewUsers && <UserManagementPanel />}

      {/* TAB 4: Audit Log (Admin Only) */}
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
    </div>
  );
}
