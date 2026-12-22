"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  Gauge,
  KeyRound,
  LineChart,
  Link2,
  Power,
  RefreshCw,
  Search,
  Settings,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { MinimalMetricChart } from "@/components/monitoring/MinimalMetricChart";
import { ImportRemoteDevicesModal } from "@/components/monitoring/ImportRemoteDevicesModal";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
  formatTimestamp,
} from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  buildDeviceGraphs,
  type TimeRangeKey,
} from "@/lib/monitoring-series";
import type { Device } from "@/types/network";

function MetricBar({ value }: { value: number }) {
  const color =
    value >= 85
      ? "bg-red-500"
      : value >= 70
        ? "bg-amber-500"
        : "bg-emerald-500";
  return (
    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
      <div
        className={`h-full rounded-full transition-all ${color}`}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export default function MonitoringPage() {
  const {
    hydrated,
    dataMode,
    sites,
    devices,
    telemetry,
    libreNmsAlerts,
    librenms,
    selectedSiteId,
    canEdit,
    isSyncingLibreNms,
    triggerLibreNmsSync,
    acknowledgeLibreNmsAlert,
    linkDeviceLibreNmsId,
    updateDevice,
    openDeviceDrawer,
  } = useGunode();

  const [statusFilter, setStatusFilter] = useState<
    "all" | "up" | "down" | "unmapped"
  >("all");
  const [search, setSearch] = useState("");
  const [autoSync, setAutoSync] = useState(true);
  const [countdown, setCountdown] = useState(
    librenms.syncIntervalMinutes * 60
  );

  const [graphTargetId, setGraphTargetId] = useState<string>("aggregate");
  const [timeRange, setTimeRange] = useState<TimeRangeKey>("6H");
  const graphsSectionRef = useRef<HTMLElement | null>(null);

  const [mappingDevice, setMappingDevice] = useState<Device | null>(null);
  const [monitorIdInput, setMonitorIdInput] = useState("");
  const [importModalOpen, setImportModalOpen] = useState(false);

  useEffect(() => {
    if (!autoSync) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoSync]);

  useEffect(() => {
    if (!autoSync || countdown > 0) return;
    const resetTimer = window.setTimeout(() => {
      setCountdown(librenms.syncIntervalMinutes * 60);
      void triggerLibreNmsSync();
    }, 0);
    return () => window.clearTimeout(resetTimer);
  }, [autoSync, countdown, librenms.syncIntervalMinutes, triggerLibreNmsSync]);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const telemetryMap = useMemo(
    () => new Map(telemetry.map((t) => [t.deviceId, t])),
    [telemetry]
  );
  const deviceMap = useMemo(
    () => new Map(devices.map((d) => [d.id, d])),
    [devices]
  );

  const siteScopedDevices = useMemo(() => {
    if (selectedSiteId === "all") return devices;
    return devices.filter((d) => d.siteId === selectedSiteId);
  }, [devices, selectedSiteId]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return siteScopedDevices.filter((d) => {
      const tel = telemetryMap.get(d.id);
      const isMapped = Boolean(d.librenmsDeviceId);
      if (statusFilter === "up" && d.status !== "up") return false;
      if (statusFilter === "down" && d.status !== "down") return false;
      if (statusFilter === "unmapped" && isMapped) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.primaryIp.toLowerCase().includes(q) ||
        (tel?.os.toLowerCase().includes(q) ?? false) ||
        (d.librenmsDeviceId ? `#${d.librenmsDeviceId}`.includes(q) : false)
      );
    });
  }, [siteScopedDevices, telemetryMap, statusFilter, search]);

  const visibleAlerts = useMemo(() => {
    return libreNmsAlerts.filter((a) => {
      const dev = deviceMap.get(a.deviceId);
      if (!dev) return false;
      if (selectedSiteId !== "all" && dev.siteId !== selectedSiteId)
        return false;
      return true;
    });
  }, [libreNmsAlerts, deviceMap, selectedSiteId]);

  const metricsSummary = useMemo(() => {
    const total = siteScopedDevices.length;
    const mapped = siteScopedDevices.filter((d) =>
      Boolean(d.librenmsDeviceId)
    ).length;
    const online = siteScopedDevices.filter((d) => d.status === "up").length;
    const down = siteScopedDevices.filter((d) => d.status === "down").length;
    const availability = total > 0 ? Math.round((online / total) * 100) : 100;

    const activeTels = siteScopedDevices
      .filter((d) => d.status === "up")
      .map((d) => telemetryMap.get(d.id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    const avgPing =
      activeTels.length > 0
        ? (
            activeTels.reduce((acc, t) => acc + (t.pingMs ?? 0), 0) /
            activeTels.length
          ).toFixed(1)
        : "0.0";

    const avgCpu =
      activeTels.length > 0
        ? Math.round(
            activeTels.reduce((acc, t) => acc + t.cpuPercent, 0) /
              activeTels.length
          )
        : 0;

    const activeUnackedAlerts = visibleAlerts.filter(
      (a) => !a.acknowledged
    ).length;

    return {
      total,
      mapped,
      online,
      down,
      availability,
      avgPing,
      avgCpu,
      activeUnackedAlerts,
    };
  }, [siteScopedDevices, telemetryMap, visibleAlerts]);

  const effectiveGraphDevice = useMemo(() => {
    if (graphTargetId === "aggregate") return null;
    return siteScopedDevices.find((d) => d.id === graphTargetId) ?? null;
  }, [graphTargetId, siteScopedDevices]);

  const effectiveGraphTargetId = effectiveGraphDevice
    ? effectiveGraphDevice.id
    : "aggregate";

  const graphBundle = useMemo(() => {
    const tel = effectiveGraphDevice
      ? telemetryMap.get(effectiveGraphDevice.id) ?? null
      : null;
    return buildDeviceGraphs(
      effectiveGraphDevice,
      tel,
      siteScopedDevices,
      telemetryMap,
      timeRange,
      librenms.lastSyncAt
    );
  }, [
    effectiveGraphDevice,
    siteScopedDevices,
    telemetryMap,
    timeRange,
    librenms.lastSyncAt,
  ]);

  const handleFocusDeviceGraph = (deviceId: string) => {
    setGraphTargetId(deviceId);
    graphsSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const handleManualSync = async () => {
    setCountdown(librenms.syncIntervalMinutes * 60);
    await triggerLibreNmsSync();
  };

  const handleToggleDeviceStatus = (dev: Device) => {
    const nextStatus = dev.status === "up" ? "down" : "up";
    void updateDevice(dev.id, {
      status: nextStatus,
      lastPolledAt: new Date().toISOString(),
      uptimeText: nextStatus === "up" ? "0d 00h 01m" : "Down 1m",
    });
  };

  const handleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mappingDevice || !monitorIdInput.trim()) return;
    void linkDeviceLibreNmsId(mappingDevice.id, Number(monitorIdInput));
    setMappingDevice(null);
    setMonitorIdInput("");
  };

  if (!hydrated) {
    return (
      <div className="space-y-5">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800"
            />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Monitoring
          </h1>
          <InfoTooltip text="Live status, alerts, and telemetry charts synced from your network poller." />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Synced
          </span>
          <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
            {formatTimestamp(librenms.lastSyncAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAutoSync((p) => !p);
              setCountdown(librenms.syncIntervalMinutes * 60);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              autoSync
                ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            {autoSync ? `Auto (${countdown}s)` : "Auto Off"}
          </button>

          {dataMode === "api" && canEdit && (
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
            >
              <Download className="h-3.5 w-3.5" />
              Import Devices
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={isSyncingLibreNms}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncingLibreNms ? "animate-spin" : ""}`}
            />
            Sync Now
          </button>

          <Link
            href="/settings"
            title="Monitoring settings"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Monitored
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Link2 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900 dark:text-white">
              {metricsSummary.mapped}
            </span>
            <span className="font-mono text-xs text-slate-400">
              / {metricsSummary.total}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-white p-5 shadow-xs dark:border-emerald-500/20 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Availability
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {metricsSummary.availability}%
            </span>
            <span className="text-xs text-slate-400">
              ({metricsSummary.online} up)
            </span>
          </div>
        </div>

        <div
          className={`rounded-2xl border bg-white p-5 shadow-xs dark:bg-slate-900 ${
            metricsSummary.down > 0 || metricsSummary.activeUnackedAlerts > 0
              ? "border-red-200 dark:border-red-500/30"
              : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
              Alerts & Down
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400">
              <Bell className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className={`font-mono text-3xl font-bold ${
                metricsSummary.activeUnackedAlerts > 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {metricsSummary.activeUnackedAlerts}
            </span>
            <span className="text-xs text-slate-400">
              alerts • {metricsSummary.down} down
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Avg Ping / CPU
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Gauge className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white">
              {metricsSummary.avgPing} ms
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-500">
              <Cpu className="h-3.5 w-3.5 text-slate-400" />
              {metricsSummary.avgCpu}%
            </span>
          </div>
        </div>
      </section>

      {/* Live Telemetry Graphs */}
      <section ref={graphsSectionRef} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <LineChart className="h-4 w-4" />
            </div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Telemetry Graphs
            </h2>
            <InfoTooltip text="Hover over any chart point to inspect exact values and timestamps." />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={effectiveGraphTargetId}
              onChange={(e) => setGraphTargetId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="aggregate">
                Site Aggregate ({siteScopedDevices.length})
              </option>
              {siteScopedDevices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.primaryIp}) {d.status === "down" ? "• DOWN" : ""}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-0.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {(["1H", "6H", "24H", "7D"] as TimeRangeKey[]).map((range) => (
                <button
                  key={range}
                  type="button"
                  onClick={() => setTimeRange(range)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                    timeRange === range
                      ? "bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <MinimalMetricChart
            title="Interface Traffic"
            subtitle={
              effectiveGraphDevice
                ? `${effectiveGraphDevice.name} (${effectiveGraphDevice.primaryIp})`
                : "Total bandwidth"
            }
            data={graphBundle.traffic}
            primary={{ label: "In", color: "#10b981", unit: "Mbps" }}
            secondary={{ label: "Out", color: "#4f46e5", unit: "Mbps" }}
            downNotice={
              effectiveGraphDevice?.status === "down"
                ? "Traffic stopped — SNMP timeout."
                : null
            }
          />

          <MinimalMetricChart
            title="CPU & Memory"
            subtitle={
              effectiveGraphDevice
                ? telemetryMap.get(effectiveGraphDevice.id)?.os ??
                  DEVICE_TYPE_LABELS[effectiveGraphDevice.type]
                : "Average compute load"
            }
            data={graphBundle.compute}
            primary={{ label: "CPU", color: "#6366f1", unit: "%" }}
            secondary={{ label: "RAM", color: "#f59e0b", unit: "%" }}
            fixedMax={100}
            downNotice={
              effectiveGraphDevice?.status === "down"
                ? "Telemetry unavailable (SNMP timeout)."
                : null
            }
          />

          <MinimalMetricChart
            title="ICMP Ping Latency"
            subtitle={
              effectiveGraphDevice
                ? `ID ${
                    effectiveGraphDevice.librenmsDeviceId
                      ? `#${effectiveGraphDevice.librenmsDeviceId}`
                      : "Unmapped"
                  }`
                : "Average ping response"
            }
            data={graphBundle.latency}
            primary={{ label: "Ping", color: "#0ea5e9", unit: "ms" }}
            downNotice={
              effectiveGraphDevice?.status === "down"
                ? "Host unreachable — 100% packet loss."
                : null
            }
          />
        </div>
      </section>

      {/* Active Alerts */}
      {visibleAlerts.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Active Alerts ({visibleAlerts.length})
              </h2>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleAlerts.map((alert) => {
              const dev = deviceMap.get(alert.deviceId);
              const isCritical = alert.severity === "critical";

              return (
                <div
                  key={alert.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs ${
                    alert.acknowledged ? "opacity-55" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-0.5 inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ring-inset ${
                        isCritical
                          ? "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/15 dark:text-red-400"
                          : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-400"
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {alert.rule}
                      </p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        {alert.message}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        {formatTimestamp(alert.triggeredAt)}
                        {alert.acknowledged ? " • Acked" : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {dev && (
                      <button
                        type="button"
                        onClick={() => openDeviceDrawer(dev.id, "credentials")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <KeyRound className="h-3 w-3" />
                        Vault
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void acknowledgeLibreNmsAlert(alert.id)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          alert.acknowledged
                            ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-400"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {alert.acknowledged ? "Acked" : "Ack"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Telemetry Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `All (${siteScopedDevices.length})` },
                { key: "up", label: `Online (${metricsSummary.online})` },
                { key: "down", label: `Down (${metricsSummary.down})` },
                {
                  key: "unmapped",
                  label: `Unmapped (${metricsSummary.total - metricsSummary.mapped})`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  statusFilter === f.key
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search device, IP, OS..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <th className="px-5 py-3">Device & OS</th>
                <th className="px-4 py-3">Site / ID</th>
                <th className="px-4 py-3">Status & SNMP</th>
                <th className="px-4 py-3">Ping</th>
                <th className="px-4 py-3">CPU / RAM</th>
                <th className="px-4 py-3">Ports & Traffic</th>
                <th className="px-4 py-3">Uptime</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDevices.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-xs text-slate-400"
                  >
                    No devices found.
                  </td>
                </tr>
              ) : (
                filteredDevices.map((dev) => {
                  const site = siteMap.get(dev.siteId);
                  const tel = telemetryMap.get(dev.id);
                  const isMapped = Boolean(dev.librenmsDeviceId);

                  return (
                    <tr
                      key={dev.id}
                      onClick={() => openDeviceDrawer(dev.id, "overview")}
                      className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                              dev.status === "down"
                                ? "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400"
                                : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400"
                            }`}
                          >
                            <DeviceTypeIcon
                              type={dev.type}
                              className="h-4 w-4"
                            />
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {dev.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400">
                              {dev.primaryIp} •{" "}
                              {tel?.os ?? DEVICE_TYPE_LABELS[dev.type]}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-700 dark:text-slate-300">
                          {site?.code ?? "—"}
                        </p>
                        {isMapped ? (
                          <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                            ID #{dev.librenmsDeviceId}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMappingDevice(dev);
                              setMonitorIdInput("");
                            }}
                            className="mt-0.5 text-[11px] font-semibold text-amber-600 underline hover:text-amber-700 dark:text-amber-400"
                          >
                            + Map ID
                          </button>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <DeviceStatusBadge status={dev.status} />
                          <span className="font-mono text-[10px] text-slate-400">
                            {!isMapped
                              ? "Unmapped"
                              : dev.status === "down"
                                ? "SNMP Timeout"
                                : "SNMP OK"}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {dev.status === "up" && tel?.pingMs != null
                          ? `${tel.pingMs} ms`
                          : "—"}
                      </td>

                      <td className="px-4 py-3.5">
                        {dev.status === "up" && tel ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <span className="w-7 text-[10px] text-slate-400">
                                CPU
                              </span>
                              <MetricBar value={tel.cpuPercent} />
                              <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {tel.cpuPercent}%
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-7 text-[10px] text-slate-400">
                                RAM
                              </span>
                              <MetricBar value={tel.memPercent} />
                              <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {tel.memPercent}%
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        {dev.status === "up" && tel ? (
                          <div className="space-y-1 font-mono text-[11px]">
                            <p className="text-slate-600 dark:text-slate-300">
                              Ports:{" "}
                              <strong>
                                {tel.portsUp}/{tel.portsTotal}
                              </strong>
                            </p>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="inline-flex items-center text-emerald-600 dark:text-emerald-400">
                                <ArrowDownLeft className="h-3 w-3" />
                                {tel.trafficInMbps}M
                              </span>
                              <span className="inline-flex items-center text-indigo-600 dark:text-indigo-400">
                                <ArrowUpRight className="h-3 w-3" />
                                {tel.trafficOutMbps}M
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <p
                          className={`font-mono font-medium ${
                            dev.status === "down"
                              ? "text-red-600 dark:text-red-400"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {dev.uptimeText ?? "—"}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {formatTimestamp(dev.lastPolledAt)}
                        </p>
                      </td>

                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleFocusDeviceGraph(dev.id)}
                            title="View telemetry graphs"
                            className={`rounded-lg border p-1.5 transition ${
                              effectiveGraphTargetId === dev.id
                                ? "border-indigo-500 bg-indigo-50 text-indigo-600 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-300"
                                : "border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                            }`}
                          >
                            <LineChart className="h-3.5 w-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleToggleDeviceStatus(dev)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                            >
                              <Power className="h-3 w-3" />
                              {dev.status === "up" ? "Down" : "Up"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openDeviceDrawer(dev.id, "credentials")
                            }
                            title="View credentials"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Map Monitor ID Modal */}
      {mappingDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleLinkSubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Link Monitor ID
              </h2>
              <button
                type="button"
                onClick={() => setMappingDevice(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                External Device ID ({mappingDevice.name})
              </label>
              <input
                type="number"
                required
                min="1"
                value={monitorIdInput}
                onChange={(e) => setMonitorIdInput(e.target.value)}
                placeholder="215"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMappingDevice(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Link
              </button>
            </div>
          </form>
        </div>
      )}
      <ImportRemoteDevicesModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
}
