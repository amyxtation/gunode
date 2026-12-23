"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Cpu,
  Gauge,
  KeyRound,
  Network,
  Play,
  Radio,
  Sliders,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { apiRequest } from "@/lib/api";
import { MinimalMetricChart } from "@/components/monitoring/MinimalMetricChart";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
  formatTimestamp,
} from "@/components/DeviceVisuals";
import {
  buildDeviceGraphs,
  TIME_RANGE_OPTIONS,
  type MetricPoint,
  type TimeRangeKey,
} from "@/lib/monitoring-series";
import type { Device, MonitorMode } from "@/types/network";

interface RawMetricSnapshot {
  polled_at: string;
  ping_ms: number | string | null;
  cpu_percent: number;
  mem_percent: number;
  traffic_in_mbps: number | string;
  traffic_out_mbps: number | string;
}

interface DiscoveredInterface {
  id: number;
  device_id: number;
  if_index: number;
  name: string;
  alias: string | null;
  admin_status: string;
  oper_status: string;
  speed_mbps: number;
  in_mbps: number;
  out_mbps: number;
  polled_at: string | null;
}

interface RawInterfaceSnapshot {
  polled_at: string;
  in_mbps: number | string;
  out_mbps: number | string;
  oper_status: string;
}

interface LivePingResponse {
  ok: boolean;
  up: boolean;
  ping_ms: number | null;
  timestamp: string;
}

const MONITOR_MODE_LABELS: Record<MonitorMode, string> = {
  icmp_snmp: "ICMP + SNMPv2c",
  icmp: "ICMP Ping",
  tcp: "TCP Probe",
  disabled: "Disabled",
};

function formatLinkSpeed(mbps: number): string {
  if (!mbps || mbps <= 0) return "—";
  if (mbps >= 1000) {
    const g = mbps / 1000;
    return Number.isInteger(g) ? `${g}G` : `${g.toFixed(1)}G`;
  }
  return `${mbps}M`;
}

function formatChartTime(iso: string, range: TimeRangeKey): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (range === "7D") {
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
    });
  }
  if (range === "5M") {
    return d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }
  return d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DeviceMonitoringDetailModal({
  device,
  onClose,
  onConfigureProbe,
  disableEscape = false,
}: {
  device: Device | null;
  onClose: () => void;
  onConfigureProbe: (device: Device) => void;
  disableEscape?: boolean;
}) {
  const {
    dataMode,
    sites,
    devices,
    telemetry,
    libreNmsAlerts,
    librenms,
    canEdit,
    pollSingleDevice,
    acknowledgeLibreNmsAlert,
    openDeviceDrawer,
  } = useGunode();

  const [timeRange, setTimeRange] = useState<TimeRangeKey>("6H");
  const [snapshots, setSnapshots] = useState<RawMetricSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const hasLoadedMetricsRef = useRef(false);
  const hasLoadedIfRef = useRef(false);

  // Auto-discovered SNMP interfaces + per-interface traffic series
  const [interfaces, setInterfaces] = useState<DiscoveredInterface[]>([]);
  const [ifFilter, setIfFilter] = useState<"up" | "all">("up");
  const [selectedIfIndex, setSelectedIfIndex] = useState<number | null>(null);
  const [ifSnapshots, setIfSnapshots] = useState<RawInterfaceSnapshot[]>([]);
  const [ifLoading, setIfLoading] = useState(false);

  // 1-second realtime Live Ping stream
  const [livePingActive, setLivePingActive] = useState(false);
  const [livePingPoints, setLivePingPoints] = useState<MetricPoint[]>([]);
  const [livePingLatest, setLivePingLatest] = useState<{
    up: boolean;
    pingMs: number | null;
  } | null>(null);
  const livePingInFlight = useRef(false);

  const liveDevice = useMemo(() => {
    if (!device) return null;
    return devices.find((d) => d.id === device.id) ?? device;
  }, [device, devices]);

  const liveDeviceId = liveDevice?.id ?? null;
  const liveDeviceHasSnmp = (liveDevice?.monitorMode ?? "icmp") === "icmp_snmp";

  const site = useMemo(() => {
    if (!liveDevice) return null;
    return sites.find((s) => s.id === liveDevice.siteId) ?? null;
  }, [liveDevice, sites]);

  const tel = useMemo(() => {
    if (!liveDevice) return null;
    return telemetry.find((t) => t.deviceId === liveDevice.id) ?? null;
  }, [liveDevice, telemetry]);

  const deviceAlerts = useMemo(() => {
    if (!liveDevice) return [];
    return libreNmsAlerts.filter((a) => a.deviceId === liveDevice.id);
  }, [liveDevice, libreNmsAlerts]);

  // Close modal with Escape key
  useEffect(() => {
    if (!liveDeviceId || disableEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [liveDeviceId, disableEscape, onClose]);

  // Reset per-device state when switching devices or closing
  useEffect(() => {
    hasLoadedMetricsRef.current = false;
    hasLoadedIfRef.current = false;
    const timer = window.setTimeout(() => {
      setSelectedIfIndex(null);
      setIfSnapshots([]);
      setInterfaces([]);
      setLivePingActive(false);
      setLivePingPoints([]);
      setLivePingLatest(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [liveDeviceId]);

  // Fetch device historical metrics (silent on background auto-sync)
  useEffect(() => {
    if (!liveDeviceId || dataMode !== "api") return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!hasLoadedMetricsRef.current) {
        setLoading(true);
      }
      apiRequest<{ snapshots: RawMetricSnapshot[] }>(
        `/monitoring/devices/${liveDeviceId}/metrics?range=${timeRange}`
      )
        .then((res) => {
          if (!cancelled) {
            hasLoadedMetricsRef.current = true;
            setSnapshots(res.snapshots ?? []);
          }
        })
        .catch(() => {
          if (!cancelled && !hasLoadedMetricsRef.current) setSnapshots([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [liveDeviceId, dataMode, timeRange, librenms.lastSyncAt]);

  // Fetch auto-discovered SNMP interfaces for SNMP devices
  useEffect(() => {
    if (!liveDeviceId || !liveDeviceHasSnmp || dataMode !== "api") return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      apiRequest<{ interfaces: DiscoveredInterface[] }>(
        `/monitoring/devices/${liveDeviceId}/interfaces`
      )
        .then((res) => {
          if (!cancelled) setInterfaces(res.interfaces ?? []);
        })
        .catch(() => {
          if (!cancelled) setInterfaces([]);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [liveDeviceId, liveDeviceHasSnmp, dataMode, librenms.lastSyncAt]);

  // Fetch per-interface historical traffic when a specific interface is selected
  useEffect(() => {
    if (!liveDeviceId || selectedIfIndex === null || dataMode !== "api") return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!hasLoadedIfRef.current) {
        setIfLoading(true);
      }
      apiRequest<{ snapshots: RawInterfaceSnapshot[] }>(
        `/monitoring/devices/${liveDeviceId}/interfaces/${selectedIfIndex}/metrics?range=${timeRange}`
      )
        .then((res) => {
          if (!cancelled) {
            hasLoadedIfRef.current = true;
            setIfSnapshots(res.snapshots ?? []);
          }
        })
        .catch(() => {
          if (!cancelled && !hasLoadedIfRef.current) setIfSnapshots([]);
        })
        .finally(() => {
          if (!cancelled) setIfLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [liveDeviceId, selectedIfIndex, timeRange, dataMode, librenms.lastSyncAt]);

  // 1-second realtime Live Ping loop
  useEffect(() => {
    if (!livePingActive || !liveDeviceId || dataMode !== "api") return;
    let cancelled = false;

    const tick = () => {
      if (cancelled || livePingInFlight.current) return;
      livePingInFlight.current = true;
      apiRequest<LivePingResponse>(
        `/monitoring/devices/${liveDeviceId}/live-ping`
      )
        .then((res) => {
          if (cancelled) return;
          const ts = new Date(res.timestamp);
          const label = Number.isNaN(ts.getTime())
            ? new Date().toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            : ts.toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              });
          const val = res.up && res.ping_ms !== null ? Number(res.ping_ms) : 0;
          setLivePingLatest({ up: res.up, pingMs: res.ping_ms });
          setLivePingPoints((prev) => {
            const next = [...prev, { label, v1: val }];
            return next.length > 60 ? next.slice(-60) : next;
          });
        })
        .catch(() => {
          // Keep stream alive across transient errors
        })
        .finally(() => {
          livePingInFlight.current = false;
        });
    };

    const initialTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);

    return () => {
      cancelled = true;
      livePingInFlight.current = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [livePingActive, liveDeviceId, dataMode]);

  const charts = useMemo(() => {
    if (!liveDevice) {
      return { traffic: [], compute: [], latency: [] };
    }
    if (dataMode !== "api") {
      const telMap = new Map(telemetry.map((t) => [t.deviceId, t]));
      return buildDeviceGraphs(
        liveDevice,
        tel,
        [liveDevice],
        telMap,
        timeRange,
        librenms.lastSyncAt
      );
    }
    const padded =
      snapshots.length === 1 ? [snapshots[0], snapshots[0]] : snapshots;

    const traffic: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: Number(s.traffic_in_mbps ?? 0),
      v2: Number(s.traffic_out_mbps ?? 0),
    }));
    const compute: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: Number(s.cpu_percent ?? 0),
      v2: Number(s.mem_percent ?? 0),
    }));
    const latency: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: s.ping_ms !== null ? Number(s.ping_ms) : 0,
    }));

    return { traffic, compute, latency };
  }, [
    liveDevice,
    dataMode,
    snapshots,
    telemetry,
    tel,
    timeRange,
    librenms.lastSyncAt,
  ]);

  const selectedInterface = useMemo(
    () => interfaces.find((i) => i.if_index === selectedIfIndex) ?? null,
    [interfaces, selectedIfIndex]
  );

  const visibleInterfaces = useMemo(() => {
    if (ifFilter === "up") {
      return interfaces.filter((i) => i.oper_status === "up");
    }
    return interfaces;
  }, [interfaces, ifFilter]);

  const interfaceTrafficSeries = useMemo<MetricPoint[]>(() => {
    if (selectedIfIndex === null) return [];
    const padded =
      ifSnapshots.length === 1
        ? [ifSnapshots[0], ifSnapshots[0]]
        : ifSnapshots;
    return padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: Number(s.in_mbps ?? 0),
      v2: Number(s.out_mbps ?? 0),
    }));
  }, [selectedIfIndex, ifSnapshots, timeRange]);

  const activeLatencySeries = useMemo<MetricPoint[]>(() => {
    if (!livePingActive) return charts.latency;
    if (livePingPoints.length === 1) {
      return [livePingPoints[0], livePingPoints[0]];
    }
    return livePingPoints;
  }, [livePingActive, livePingPoints, charts.latency]);

  if (!liveDevice) return null;

  const mode = liveDevice.monitorMode ?? "icmp";
  const hasSnmp = mode === "icmp_snmp";
  const downNotice =
    liveDevice.status === "down"
      ? `${liveDevice.name} is currently unreachable (Down).`
      : null;

  const handleProbe = async () => {
    setProbing(true);
    await pollSingleDevice(liveDevice.id);
    setProbing(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <DeviceTypeIcon type={liveDevice.type} className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                  {liveDevice.name}
                </h2>
                <DeviceStatusBadge status={liveDevice.status} />
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {MONITOR_MODE_LABELS[mode]}
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
                {liveDevice.primaryIp} • {site?.name ?? "—"} •{" "}
                {DEVICE_TYPE_LABELS[liveDevice.type]}
                {tel?.os ? ` • ${tel.os}` : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Quick Live Metric Strip */}
          <div
            className={`grid gap-3 ${
              hasSnmp
                ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
                : "grid-cols-2"
            }`}
          >
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <Gauge className="h-3 w-3 text-indigo-500" />
                Latency
              </p>
              <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                {livePingActive && livePingLatest
                  ? livePingLatest.up && livePingLatest.pingMs !== null
                    ? `${livePingLatest.pingMs} ms`
                    : "Timeout"
                  : tel?.pingMs !== null && tel?.pingMs !== undefined
                    ? `${tel.pingMs} ms`
                    : "—"}
              </p>
            </div>
            {hasSnmp ? (
              <>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-[11px] text-slate-500">Uptime</p>
                  <p className="mt-1 truncate font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {liveDevice.uptimeText || "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Cpu className="h-3 w-3 text-amber-500" />
                    CPU / Mem
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {tel && tel.snmpStatus === "ok"
                      ? `${tel.cpuPercent}% / ${tel.memPercent}%`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Network className="h-3 w-3 text-sky-500" />
                    Ports
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {tel && tel.portsTotal > 0
                      ? `${tel.portsUp}/${tel.portsTotal}`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <ArrowDownLeft className="h-3 w-3 text-indigo-500" />
                    Traffic In
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-indigo-600 dark:text-indigo-400">
                    {tel && tel.snmpStatus === "ok"
                      ? `${tel.trafficInMbps} Mbps`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <ArrowUpRight className="h-3 w-3 text-emerald-500" />
                    Traffic Out
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {tel && tel.snmpStatus === "ok"
                      ? `${tel.trafficOutMbps} Mbps`
                      : "—"}
                  </p>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[11px] text-slate-500">Last Polled</p>
                <p className="mt-1 truncate font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {formatTimestamp(liveDevice.lastPolledAt)}
                </p>
              </div>
            )}
          </div>

          {/* Device Historical & Live Graphs */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <span>Telemetry</span>
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  Last polled: {formatTimestamp(liveDevice.lastPolledAt)}
                </span>
                {loading && (
                  <span className="text-[11px] font-normal text-slate-400">
                    Loading...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasSnmp && interfaces.length > 0 && (
                  <select
                    value={
                      selectedIfIndex === null ? "all" : String(selectedIfIndex)
                    }
                    onChange={(e) =>
                      setSelectedIfIndex(
                        e.target.value === "all" ? null : Number(e.target.value)
                      )
                    }
                    className="max-w-[240px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="all">
                      Traffic: All Interfaces (
                      {interfaces.filter((i) => i.oper_status === "up").length}{" "}
                      up)
                    </option>
                    {interfaces.map((iface) => (
                      <option key={iface.if_index} value={iface.if_index}>
                        {iface.name}
                        {iface.alias ? ` — ${iface.alias}` : ""} [
                        {iface.oper_status.toUpperCase()}
                        {iface.speed_mbps > 0
                          ? ` • ${formatLinkSpeed(iface.speed_mbps)}`
                          : ""}
                        ]
                      </option>
                    ))}
                  </select>
                )}

                {dataMode === "api" && mode !== "disabled" && (
                  <button
                    type="button"
                    onClick={() => {
                      setLivePingPoints([]);
                      setLivePingLatest(null);
                      setLivePingActive((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[11px] font-bold transition ${
                      livePingActive
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    <Radio
                      className={`h-3.5 w-3.5 ${
                        livePingActive ? "animate-pulse text-emerald-500" : ""
                      }`}
                    />
                    LIVE 1s
                  </button>
                )}

                <div className="flex flex-wrap items-center gap-0.5 rounded-xl bg-slate-100 p-1 text-[11px] dark:bg-slate-800">
                  {TIME_RANGE_OPTIONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTimeRange(r)}
                      className={`rounded-lg px-2 py-1 font-mono font-semibold transition ${
                        timeRange === r
                          ? "bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {dataMode === "api" &&
            !livePingActive &&
            charts.latency.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-800">
                No historical samples yet for {liveDevice.name}. Click{" "}
                <strong>Probe Now</strong> or enable <strong>LIVE 1s</strong>.
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 gap-4 ${
                  hasSnmp ? "lg:grid-cols-3" : ""
                }`}
              >
                {hasSnmp && (
                  <>
                    <MinimalMetricChart
                      title={
                        selectedInterface
                          ? `Traffic — ${selectedInterface.name}`
                          : "Network Traffic"
                      }
                      subtitle={
                        selectedInterface
                          ? [
                              selectedInterface.alias,
                              selectedInterface.speed_mbps > 0
                                ? formatLinkSpeed(selectedInterface.speed_mbps)
                                : null,
                              ifLoading ? "Loading..." : null,
                            ]
                              .filter(Boolean)
                              .join(" • ") || "SNMPv2c Interface"
                          : "All Interfaces (SNMPv2c 64-bit)"
                      }
                      data={
                        selectedInterface
                          ? interfaceTrafficSeries
                          : charts.traffic
                      }
                      primary={{
                        label: "Inbound",
                        color: "#4f46e5",
                        unit: "Mbps",
                      }}
                      secondary={{
                        label: "Outbound",
                        color: "#10b981",
                        unit: "Mbps",
                      }}
                      downNotice={downNotice}
                    />
                    <MinimalMetricChart
                      title="CPU & Memory"
                      subtitle="SNMPv2c Real Load"
                      data={charts.compute}
                      primary={{ label: "CPU", color: "#f59e0b", unit: "%" }}
                      secondary={{
                        label: "Memory",
                        color: "#0ea5e9",
                        unit: "%",
                      }}
                      fixedMax={100}
                      downNotice={downNotice}
                    />
                  </>
                )}
                <MinimalMetricChart
                  title={
                    livePingActive ? "Ping Latency (Live 1s)" : "Ping Latency"
                  }
                  subtitle={
                    livePingActive
                      ? `${liveDevice.primaryIp} • 1s realtime stream (${livePingPoints.length}s)`
                      : `${liveDevice.primaryIp} RTT`
                  }
                  data={activeLatencySeries}
                  primary={{ label: "RTT", color: "#6366f1", unit: "ms" }}
                  downNotice={
                    livePingActive && livePingLatest && !livePingLatest.up
                      ? `${liveDevice.primaryIp} — Request timed out.`
                      : downNotice
                  }
                />
              </div>
            )}
          </div>

          {/* Auto-Discovered SNMP Interfaces Table (Click any port to view its traffic graph) */}
          {hasSnmp && (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <Network className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Interfaces ({interfaces.length})</span>
                  {selectedInterface && (
                    <button
                      type="button"
                      onClick={() => setSelectedIfIndex(null)}
                      className="rounded-lg bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300"
                    >
                      Showing: {selectedInterface.name} ×
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-[10px] dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setIfFilter("up")}
                    className={`rounded-md px-2 py-0.5 font-semibold transition ${
                      ifFilter === "up"
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    Up (
                    {interfaces.filter((i) => i.oper_status === "up").length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setIfFilter("all")}
                    className={`rounded-md px-2 py-0.5 font-semibold transition ${
                      ifFilter === "all"
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    All ({interfaces.length})
                  </button>
                </div>
              </div>

              {visibleInterfaces.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-400">
                  No interfaces discovered yet. Click <strong>Probe Now</strong>{" "}
                  to poll SNMP interfaces.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-white dark:bg-slate-900">
                      <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800">
                        <th className="px-4 py-2">Interface</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Speed</th>
                        <th className="px-3 py-2 text-right">In</th>
                        <th className="px-4 py-2 text-right">Out</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {visibleInterfaces.map((iface) => {
                        const isSelected = selectedIfIndex === iface.if_index;
                        return (
                          <tr
                            key={iface.if_index}
                            onClick={() =>
                              setSelectedIfIndex(
                                isSelected ? null : iface.if_index
                              )
                            }
                            className={`cursor-pointer transition ${
                              isSelected
                                ? "bg-indigo-50/90 dark:bg-indigo-500/15"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            }`}
                          >
                            <td className="px-4 py-2">
                              <p className="font-mono font-semibold text-slate-900 dark:text-white">
                                {iface.name}
                              </p>
                              {iface.alias && (
                                <p className="truncate text-[10px] text-slate-400">
                                  {iface.alias}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  iface.oper_status === "up"
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                    : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                }`}
                              >
                                {iface.oper_status}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                              {formatLinkSpeed(iface.speed_mbps)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                              {iface.in_mbps.toFixed(2)} Mbps
                            </td>
                            <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                              {iface.out_mbps.toFixed(2)} Mbps
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Device-Scoped Active Alerts */}
          {deviceAlerts.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-red-200/80 dark:border-red-500/30">
              <div className="flex items-center gap-2 border-b border-red-100 bg-red-50/60 px-4 py-2.5 text-xs font-bold text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                Open Alerts ({deviceAlerts.length})
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {deviceAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {alert.rule}
                      </span>
                      <p className="text-slate-500 dark:text-slate-400">
                        {alert.message}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void acknowledgeLibreNmsAlert(alert.id)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          alert.acknowledged
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {alert.acknowledged ? "Acked" : "Ack"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80">
          {canEdit && (
            <>
              <button
                type="button"
                disabled={probing || mode === "disabled"}
                onClick={() => void handleProbe()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play
                  className={`h-3.5 w-3.5 ${probing ? "animate-pulse" : ""}`}
                />
                {probing ? "Probing..." : "Probe Now"}
              </button>
              <button
                type="button"
                onClick={() => onConfigureProbe(liveDevice)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Sliders className="h-3.5 w-3.5" />
                Config
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              openDeviceDrawer(liveDevice.id, "credentials");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Vault
          </button>
        </div>
      </div>
    </div>
  );
}
