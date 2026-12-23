"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  Gauge,
  GripVertical,
  KeyRound,
  LayoutGrid,
  LineChart,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Sliders,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { apiRequest } from "@/lib/api";
import {
  MonitoringGraphWidget,
  type GraphWidgetType,
} from "@/components/monitoring/MonitoringGraphWidget";
import { DeviceMonitoringDetailModal } from "@/components/monitoring/DeviceMonitoringDetailModal";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
  formatTimestamp,
} from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import { TIME_RANGE_OPTIONS, type TimeRangeKey } from "@/lib/monitoring-series";
import type { Device, MonitorMode } from "@/types/network";

type WidgetType =
  | "availability"
  | "active_alerts"
  | "avg_latency"
  | "avg_cpu"
  | "alert_feed"
  | GraphWidgetType;

interface MonitoringWidgetInstance {
  id: string;
  type: WidgetType;
  deviceId: string; // "aggregate" or specific device ID
  ifIndex?: number | null;
  ifLabel?: string | null;
  timeRange: TimeRangeKey;
}

interface PickerInterfaceItem {
  if_index: number;
  name: string;
  alias: string | null;
  oper_status: string;
  speed_mbps: number;
}

interface WidgetCatalogItem {
  type: WidgetType;
  title: string;
  category: "KPI" | "Graph" | "Alerts";
  supportsDevicePicker: boolean;
  isGraph: boolean;
  allowsIcmpOnly: boolean;
  icon: typeof Activity;
}

const WIDGET_STORAGE_KEY = "gunode_monitoring_widgets_v2";

const WIDGET_CATALOG: WidgetCatalogItem[] = [
  {
    type: "graph_traffic",
    title: "Network Traffic Graph",
    category: "Graph",
    supportsDevicePicker: true,
    isGraph: true,
    allowsIcmpOnly: false,
    icon: LineChart,
  },
  {
    type: "graph_latency",
    title: "Ping Latency Graph",
    category: "Graph",
    supportsDevicePicker: true,
    isGraph: true,
    allowsIcmpOnly: true,
    icon: Gauge,
  },
  {
    type: "graph_compute",
    title: "CPU & Memory Graph",
    category: "Graph",
    supportsDevicePicker: true,
    isGraph: true,
    allowsIcmpOnly: false,
    icon: Cpu,
  },
  {
    type: "graph_all",
    title: "All Telemetry (3-in-1)",
    category: "Graph",
    supportsDevicePicker: true,
    isGraph: true,
    allowsIcmpOnly: false,
    icon: LineChart,
  },
  {
    type: "availability",
    title: "Availability",
    category: "KPI",
    supportsDevicePicker: true,
    isGraph: false,
    allowsIcmpOnly: true,
    icon: CheckCircle2,
  },
  {
    type: "active_alerts",
    title: "Active Alerts KPI",
    category: "KPI",
    supportsDevicePicker: true,
    isGraph: false,
    allowsIcmpOnly: true,
    icon: Bell,
  },
  {
    type: "avg_latency",
    title: "Latency KPI",
    category: "KPI",
    supportsDevicePicker: true,
    isGraph: false,
    allowsIcmpOnly: true,
    icon: Gauge,
  },
  {
    type: "avg_cpu",
    title: "SNMP CPU KPI",
    category: "KPI",
    supportsDevicePicker: true,
    isGraph: false,
    allowsIcmpOnly: false,
    icon: Cpu,
  },
  {
    type: "alert_feed",
    title: "Active Alerts Feed",
    category: "Alerts",
    supportsDevicePicker: true,
    isGraph: false,
    allowsIcmpOnly: true,
    icon: AlertTriangle,
  },
];

const VALID_WIDGET_TYPES = new Set<WidgetType>(
  WIDGET_CATALOG.map((w) => w.type)
);

const MONITOR_MODE_LABELS: Record<MonitorMode, string> = {
  icmp_snmp: "ICMP + SNMPv2c",
  icmp: "ICMP Ping",
  tcp: "TCP Probe",
  disabled: "Disabled",
};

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

/**
 * Chunk widgets into rows of up to 3 items so each row auto-adjusts cleanly:
 * 1 item -> 1 full-width column
 * 2 items -> 2 equal columns
 * 3 items -> 3 equal columns (max 3 per row)
 */
function chunkRows<T>(items: T[], maxPerRow = 3): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += maxPerRow) {
    rows.push(items.slice(i, i + maxPerRow));
  }
  return rows;
}

function rowGridClass(count: number): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 md:grid-cols-2";
  return "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";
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
    pollSingleDevice,
    acknowledgeLibreNmsAlert,
    updateDevice,
    openDeviceDrawer,
    pushToast,
  } = useGunode();

  // Saved (locked) dashboard widgets vs draft widgets while editing
  const [savedWidgets, setSavedWidgets] = useState<MonitoringWidgetInstance[]>(
    []
  );
  const [draftWidgets, setDraftWidgets] = useState<MonitoringWidgetInstance[]>(
    []
  );
  const [editDashboard, setEditDashboard] = useState(false);
  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);

  // Add Widget modal state
  const [widgetPickerOpen, setWidgetPickerOpen] = useState(false);
  const [pickerType, setPickerType] = useState<WidgetType>("graph_traffic");
  const [pickerDeviceId, setPickerDeviceId] = useState<string>("aggregate");
  const [pickerIfIndex, setPickerIfIndex] = useState<string>("all");
  const [pickerInterfaces, setPickerInterfaces] = useState<
    PickerInterfaceItem[]
  >([]);
  const [pickerRange, setPickerRange] = useState<TimeRangeKey>("6H");

  const [statusFilter, setStatusFilter] = useState<
    "all" | "up" | "down" | "snmp" | "disabled"
  >("all");
  const [search, setSearch] = useState("");
  const [countdown, setCountdown] = useState(
    librenms.syncIntervalMinutes * 60
  );

  // Per-device inspection & probe config modals
  const [detailDevice, setDetailDevice] = useState<Device | null>(null);
  const [probingDeviceId, setProbingDeviceId] = useState<string | null>(null);
  const [configDevice, setConfigDevice] = useState<Device | null>(null);
  const [cfgMode, setCfgMode] = useState<MonitorMode>("icmp_snmp");
  const [cfgSnmpCommunity, setCfgSnmpCommunity] = useState("");
  const [cfgClearSnmp, setCfgClearSnmp] = useState(false);
  const [cfgSnmpPort, setCfgSnmpPort] = useState("161");
  const [cfgTcpPort, setCfgTcpPort] = useState("22");

  // Load saved widget layout from localStorage (EMPTY [] by default!)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(WIDGET_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const cleaned: MonitoringWidgetInstance[] = parsed
              .filter(
                (item): item is MonitoringWidgetInstance =>
                  item !== null &&
                  typeof item === "object" &&
                  typeof item.id === "string" &&
                  VALID_WIDGET_TYPES.has(item.type as WidgetType)
              )
              .map((item) => ({
                id: item.id,
                type: item.type,
                deviceId:
                  typeof item.deviceId === "string"
                    ? item.deviceId
                    : "aggregate",
                ifIndex:
                  typeof item.ifIndex === "number" ? item.ifIndex : null,
                ifLabel:
                  typeof item.ifLabel === "string" ? item.ifLabel : null,
                timeRange: TIME_RANGE_OPTIONS.includes(
                  item.timeRange as TimeRangeKey
                )
                  ? (item.timeRange as TimeRangeKey)
                  : "6H",
              }));
            setSavedWidgets(cleaned);
          }
        }
      } catch {
        // Keep empty default
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Close Config / Add Widget modals cleanly with Escape key
  useEffect(() => {
    if (!configDevice && !widgetPickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (configDevice) {
        e.preventDefault();
        setConfigDevice(null);
      } else if (widgetPickerOpen) {
        e.preventDefault();
        setWidgetPickerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [configDevice, widgetPickerOpen]);

  // Passive auto-poll countdown timer (non-clickable status display)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const maxSec = Math.max(15, librenms.syncIntervalMinutes * 60);
      setCountdown((prev) => {
        const capped = prev > maxSec ? maxSec : prev;
        return capped <= 1 ? 0 : capped - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [librenms.syncIntervalMinutes]);

  // Load auto-discovered SNMP interfaces when adding a Network Traffic Graph for a specific device
  useEffect(() => {
    if (
      !widgetPickerOpen ||
      pickerType !== "graph_traffic" ||
      pickerDeviceId === "aggregate" ||
      dataMode !== "api"
    ) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      apiRequest<{ interfaces: PickerInterfaceItem[] }>(
        `/monitoring/devices/${pickerDeviceId}/interfaces`
      )
        .then((res) => {
          if (!cancelled) setPickerInterfaces(res.interfaces ?? []);
        })
        .catch(() => {
          if (!cancelled) setPickerInterfaces([]);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [widgetPickerOpen, pickerType, pickerDeviceId, dataMode]);

  useEffect(() => {
    if (countdown > 0) return;
    const resetTimer = window.setTimeout(() => {
      setCountdown(librenms.syncIntervalMinutes * 60);
      void triggerLibreNmsSync({ silent: true });
    }, 0);
    return () => window.clearTimeout(resetTimer);
  }, [countdown, librenms.syncIntervalMinutes, triggerLibreNmsSync]);

  const activeWidgets = editDashboard ? draftWidgets : savedWidgets;
  const widgetRows = useMemo(() => chunkRows(activeWidgets, 3), [activeWidgets]);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const deviceMap = useMemo(
    () => new Map(devices.map((d) => [d.id, d])),
    [devices]
  );
  const telemetryMap = useMemo(
    () => new Map(telemetry.map((t) => [t.deviceId, t])),
    [telemetry]
  );

  const siteScopedDevices = useMemo(() => {
    if (selectedSiteId === "all") return devices;
    return devices.filter((d) => d.siteId === selectedSiteId);
  }, [devices, selectedSiteId]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return siteScopedDevices.filter((d) => {
      const mode = d.monitorMode ?? "icmp";
      if (statusFilter === "up" && d.status !== "up") return false;
      if (statusFilter === "down" && d.status !== "down") return false;
      if (statusFilter === "snmp" && mode !== "icmp_snmp") return false;
      if (statusFilter === "disabled" && mode !== "disabled") return false;
      if (!q) return true;
      const tel = telemetryMap.get(d.id);
      return (
        d.name.toLowerCase().includes(q) ||
        d.primaryIp.toLowerCase().includes(q) ||
        (tel?.os ?? "").toLowerCase().includes(q) ||
        (d.vendor ?? "").toLowerCase().includes(q)
      );
    });
  }, [siteScopedDevices, statusFilter, search, telemetryMap]);

  // Dashboard Edit / Save & Lock controls
  const enterEditDashboard = () => {
    setDraftWidgets(savedWidgets.map((w) => ({ ...w })));
    setEditDashboard(true);
  };

  const handleSaveAndLockDashboard = () => {
    setSavedWidgets(draftWidgets);
    try {
      window.localStorage.setItem(
        WIDGET_STORAGE_KEY,
        JSON.stringify(draftWidgets)
      );
    } catch {
      // Ignore storage error
    }
    setEditDashboard(false);
    setDraggedWidgetId(null);
    pushToast({
      title: "Dashboard saved & locked",
      description: `${draftWidgets.length} widget(s) locked in position.`,
      variant: "success",
    });
  };

  const handleCancelEditDashboard = () => {
    setDraftWidgets([]);
    setEditDashboard(false);
    setDraggedWidgetId(null);
  };

  const getEligibleDevicesForWidget = (type: WidgetType) => {
    const meta = WIDGET_CATALOG.find((c) => c.type === type);
    if (meta && !meta.allowsIcmpOnly) {
      return siteScopedDevices.filter(
        (d) => (d.monitorMode ?? "icmp") === "icmp_snmp"
      );
    }
    return siteScopedDevices;
  };

  const handleSelectPickerType = (nextType: WidgetType) => {
    setPickerType(nextType);
    setPickerIfIndex("all");
    const eligible = getEligibleDevicesForWidget(nextType);
    if (
      pickerDeviceId !== "aggregate" &&
      !eligible.some((d) => d.id === pickerDeviceId)
    ) {
      setPickerDeviceId(eligible[0]?.id ?? "aggregate");
      setPickerInterfaces([]);
    }
  };

  const openAddWidgetModal = () => {
    if (!editDashboard) {
      setDraftWidgets(savedWidgets.map((w) => ({ ...w })));
      setEditDashboard(true);
    }
    const defaultType: WidgetType = "graph_traffic";
    const eligible = getEligibleDevicesForWidget(defaultType);
    setPickerType(defaultType);
    setPickerDeviceId(eligible[0]?.id ?? "aggregate");
    setPickerIfIndex("all");
    setPickerInterfaces([]);
    setPickerRange("6H");
    setWidgetPickerOpen(true);
  };

  const handleConfirmAddWidget = (e: React.FormEvent) => {
    e.preventDefault();
    const eligible = getEligibleDevicesForWidget(pickerType);
    const resolvedDeviceId =
      pickerDeviceId === "aggregate" ||
      eligible.some((d) => d.id === pickerDeviceId)
        ? pickerDeviceId
        : eligible[0]?.id ?? "aggregate";
    const pickedIf =
      pickerType === "graph_traffic" &&
      resolvedDeviceId !== "aggregate" &&
      pickerIfIndex !== "all"
        ? pickerInterfaces.find((i) => String(i.if_index) === pickerIfIndex) ??
          null
        : null;
    const next: MonitoringWidgetInstance = {
      id: `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type: pickerType,
      deviceId: resolvedDeviceId || "aggregate",
      ifIndex: pickedIf ? pickedIf.if_index : null,
      ifLabel: pickedIf ? pickedIf.name : null,
      timeRange: pickerRange,
    };
    setDraftWidgets((prev) => [...prev, next]);
    setWidgetPickerOpen(false);
  };

  const removeDraftWidget = (id: string) => {
    setDraftWidgets((prev) => prev.filter((w) => w.id !== id));
  };

  const moveDraftWidget = (index: number, delta: -1 | 1) => {
    setDraftWidgets((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const reorderDraftByDrag = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setDraftWidgets((prev) => {
      const fromIdx = prev.findIndex((w) => w.id === sourceId);
      const toIdx = prev.findIndex((w) => w.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const updateWidgetTimeRange = (widgetId: string, nextRange: TimeRangeKey) => {
    if (editDashboard) {
      setDraftWidgets((prev) =>
        prev.map((w) => (w.id === widgetId ? { ...w, timeRange: nextRange } : w))
      );
    } else {
      setSavedWidgets((prev) => {
        const updated = prev.map((w) =>
          w.id === widgetId ? { ...w, timeRange: nextRange } : w
        );
        try {
          window.localStorage.setItem(
            WIDGET_STORAGE_KEY,
            JSON.stringify(updated)
          );
        } catch {
          // Ignore storage error
        }
        return updated;
      });
    }
  };

  const handleManualPollAll = async () => {
    setCountdown(librenms.syncIntervalMinutes * 60);
    await triggerLibreNmsSync();
  };

  const handleProbeOne = async (deviceId: string) => {
    setProbingDeviceId(deviceId);
    await pollSingleDevice(deviceId);
    setProbingDeviceId(null);
  };

  const openConfigModal = (dev: Device) => {
    setConfigDevice(dev);
    setCfgMode(dev.monitorMode ?? "icmp");
    setCfgSnmpCommunity("");
    setCfgClearSnmp(false);
    setCfgSnmpPort(String(dev.snmpPort ?? 161));
    setCfgTcpPort(String(dev.tcpPort ?? 22));
  };

  const handleSaveDeviceMonitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configDevice) return;
    await updateDevice(configDevice.id, {
      monitorMode: cfgMode,
      snmpPort: Number(cfgSnmpPort) || 161,
      tcpPort: cfgMode === "tcp" ? Number(cfgTcpPort) || 22 : null,
      snmpCommunity: cfgSnmpCommunity.trim() || undefined,
      clearSnmpCommunity: cfgClearSnmp,
    });
    setConfigDevice(null);
  };

  // Compute scoped metrics for any widget (single device OR all devices)
  const computeWidgetMetrics = (deviceId: string) => {
    const targetDev =
      deviceId !== "aggregate" ? deviceMap.get(deviceId) ?? null : null;
    const scopedDevs = targetDev ? [targetDev] : siteScopedDevices;

    const total = scopedDevs.length;
    const monitored = scopedDevs.filter(
      (d) => (d.monitorMode ?? "icmp") !== "disabled"
    ).length;
    const online = scopedDevs.filter((d) => d.status === "up").length;
    const down = scopedDevs.filter((d) => d.status === "down").length;
    const availability = total > 0 ? Math.round((online / total) * 100) : 100;

    const activeTels = scopedDevs
      .filter((d) => d.status === "up")
      .map((d) => telemetryMap.get(d.id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    const pingTels = activeTels.filter((t) => t.pingMs !== null);
    const avgPing =
      pingTels.length > 0
        ? (
            pingTels.reduce((acc, t) => acc + (t.pingMs ?? 0), 0) /
            pingTels.length
          ).toFixed(1)
        : "0.0";

    const snmpTels = activeTels.filter((t) => t.snmpStatus === "ok");
    const avgCpu =
      snmpTels.length > 0
        ? Math.round(
            snmpTels.reduce((acc, t) => acc + t.cpuPercent, 0) / snmpTels.length
          )
        : 0;

    const scopedIds = new Set(scopedDevs.map((d) => d.id));
    const scopedAlerts = libreNmsAlerts.filter((a) => scopedIds.has(a.deviceId));
    const unackedAlerts = scopedAlerts.filter((a) => !a.acknowledged).length;

    return {
      targetDev,
      label: targetDev
        ? `${targetDev.name} (${targetDev.primaryIp})`
        : "All Devices",
      total,
      monitored,
      online,
      down,
      availability,
      avgPing,
      avgCpu,
      scopedAlerts,
      unackedAlerts,
    };
  };

  const renderWidgetContent = (w: MonitoringWidgetInstance) => {
    if (
      w.type === "graph_traffic" ||
      w.type === "graph_compute" ||
      w.type === "graph_latency" ||
      w.type === "graph_all"
    ) {
      return (
        <MonitoringGraphWidget
          type={w.type}
          deviceId={w.deviceId}
          ifIndex={w.ifIndex}
          ifLabel={w.ifLabel}
          timeRange={w.timeRange}
          onChangeTimeRange={(next) => updateWidgetTimeRange(w.id, next)}
        />
      );
    }

    const m = computeWidgetMetrics(w.deviceId);

    switch (w.type) {
      case "availability":
        return (
          <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Availability</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
              {m.availability}%
            </p>
            <p className="mt-1 truncate text-xs text-slate-500">
              {m.targetDev ? (
                <>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {m.targetDev.name}
                  </span>{" "}
                  • {m.targetDev.status.toUpperCase()}
                </>
              ) : (
                <>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {m.online} up
                  </span>{" "}
                  •{" "}
                  <span
                    className={
                      m.down > 0
                        ? "font-semibold text-red-600 dark:text-red-400"
                        : ""
                    }
                  >
                    {m.down} down
                  </span>{" "}
                  • {m.monitored}/{m.total}
                </>
              )}
            </p>
          </div>
        );

      case "active_alerts":
        return (
          <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Active Alerts</span>
              <Bell
                className={`h-4 w-4 ${
                  m.unackedAlerts > 0 ? "text-red-500" : "text-slate-400"
                }`}
              />
            </div>
            <p
              className={`mt-2 font-mono text-2xl font-bold ${
                m.unackedAlerts > 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {m.unackedAlerts}
            </p>
            <p className="mt-1 truncate text-xs text-slate-500">
              {m.label} • {m.scopedAlerts.length} open
            </p>
          </div>
        );

      case "avg_latency":
        return (
          <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{m.targetDev ? "Ping Latency" : "Avg Latency"}</span>
              <Gauge className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
              {m.avgPing} <span className="text-sm font-medium">ms</span>
            </p>
            <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
              {m.label}
            </p>
          </div>
        );

      case "avg_cpu":
        return (
          <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{m.targetDev ? "SNMP CPU" : "Avg SNMP CPU"}</span>
              <Cpu className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
              {m.avgCpu}%
            </p>
            <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
              {m.label}
            </p>
          </div>
        );

      case "alert_feed":
        return (
          <div className="h-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    m.scopedAlerts.length > 0
                      ? "text-red-500"
                      : "text-emerald-500"
                  }`}
                />
                <span className="truncate">
                  Alerts ({m.scopedAlerts.length}) —{" "}
                  {m.targetDev ? m.targetDev.name : "All"}
                </span>
              </div>
              <Link
                href="/settings"
                className="shrink-0 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Channels →
              </Link>
            </div>
            {m.scopedAlerts.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-400">
                No active alerts.
              </div>
            ) : (
              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {m.scopedAlerts.map((alert) => {
                  const dev = deviceMap.get(alert.deviceId);
                  return (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              alert.severity === "critical"
                                ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                                : "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                            }`}
                          >
                            {alert.severity}
                          </span>
                          <span className="truncate font-semibold text-slate-900 dark:text-white">
                            {dev?.name ?? "Device"} — {alert.rule}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {alert.message}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void acknowledgeLibreNmsAlert(alert.id)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${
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
                  );
                })}
              </div>
            )}
          </div>
        );
    }
  };

  if (!hydrated) {
    return (
      <div className="space-y-5">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  const selectedCatalogItem = WIDGET_CATALOG.find((c) => c.type === pickerType);
  const eligiblePickerDevices = selectedCatalogItem
    ? selectedCatalogItem.allowsIcmpOnly
      ? siteScopedDevices
      : siteScopedDevices.filter(
          (d) => (d.monitorMode ?? "icmp") === "icmp_snmp"
        )
    : siteScopedDevices;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Monitoring
          </h1>
          <InfoTooltip text="Click Edit Dashboard to add per-device widgets and arrange rows (max 3 per row), then Save & Lock. Click any device below for live details." />
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
              editDashboard
                ? "bg-amber-50 text-amber-700 ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                : "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-400"
            }`}
          >
            {editDashboard ? (
              <>
                <Edit3 className="h-3 w-3" />
                Editing
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" />
                Locked
              </>
            )}
          </span>
          <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
            {formatTimestamp(librenms.lastSyncAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!editDashboard ? (
            <button
              type="button"
              onClick={enterEditDashboard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Dashboard
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={openAddWidgetModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Widget
              </button>
              <button
                type="button"
                onClick={handleCancelEditDashboard}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAndLockDashboard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <Save className="h-3.5 w-3.5" />
                Save & Lock
              </button>
            </>
          )}

          {/* Non-clickable countdown status only */}
          <span
            aria-label="Next poll countdown"
            className="inline-flex cursor-default select-none items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {countdown}s
          </span>

          {/* Icon-only Sync/Poll Now button next to Settings */}
          <button
            type="button"
            onClick={() => void handleManualPollAll()}
            disabled={isSyncingLibreNms}
            title="Poll all devices now"
            aria-label="Poll all devices now"
            className="inline-flex items-center justify-center rounded-xl bg-indigo-600 p-2 text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isSyncingLibreNms ? "animate-spin" : ""}`}
            />
          </button>

          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </Link>
        </div>
      </div>

      {/* Customizable Auto-Adjust Widget Canvas (1 col -> 2 cols -> max 3 cols per row) */}
      <section className="space-y-4">
        {activeWidgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-8 text-center dark:border-slate-700 dark:bg-slate-900/50">
            <LayoutGrid className="h-7 w-7 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              No monitoring widget pinned
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {widgetRows.map((row, rowIdx) => (
              <div
                key={`row-${rowIdx}`}
                className={`grid gap-4 ${rowGridClass(row.length)}`}
              >
                {row.map((widget, colIdx) => {
                  const globalIdx = rowIdx * 3 + colIdx;
                  const meta = WIDGET_CATALOG.find(
                    (c) => c.type === widget.type
                  );
                  const dev =
                    widget.deviceId !== "aggregate"
                      ? deviceMap.get(widget.deviceId)
                      : null;

                  return (
                    <div
                      key={widget.id}
                      draggable={editDashboard}
                      onDragStart={() => {
                        if (editDashboard) setDraggedWidgetId(widget.id);
                      }}
                      onDragOver={(e) => {
                        if (editDashboard) e.preventDefault();
                      }}
                      onDrop={() => {
                        if (editDashboard && draggedWidgetId) {
                          reorderDraftByDrag(draggedWidgetId, widget.id);
                          setDraggedWidgetId(null);
                        }
                      }}
                      onDragEnd={() => setDraggedWidgetId(null)}
                      className={`flex flex-col ${
                        editDashboard
                          ? "rounded-2xl ring-2 ring-indigo-500/35 ring-offset-2 ring-offset-slate-50 transition dark:ring-offset-slate-950"
                          : ""
                      } ${
                        draggedWidgetId === widget.id ? "opacity-60" : ""
                      }`}
                    >
                      {editDashboard && (
                        <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-2.5 py-1.5 text-[11px] dark:border-indigo-500/30 dark:bg-indigo-500/15">
                          <div className="flex min-w-0 items-center gap-1.5 font-semibold text-indigo-800 dark:text-indigo-200">
                            <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-indigo-500" />
                            <span className="truncate">
                              {meta?.title ?? widget.type}
                              {dev ? ` • ${dev.name}` : " • All Devices"}
                              {widget.ifLabel ? ` (${widget.ifLabel})` : ""}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              disabled={globalIdx === 0}
                              onClick={() => moveDraftWidget(globalIdx, -1)}
                              title="Move left"
                              className="rounded p-1 text-indigo-600 hover:bg-indigo-100 disabled:opacity-30 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={globalIdx === activeWidgets.length - 1}
                              onClick={() => moveDraftWidget(globalIdx, 1)}
                              title="Move right"
                              className="rounded p-1 text-indigo-600 hover:bg-indigo-100 disabled:opacity-30 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeDraftWidget(widget.id)}
                              title="Remove widget"
                              className="rounded p-1 text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-500/20"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex-1">{renderWidgetContent(widget)}</div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Devices List — Click any device to inspect detailed monitoring */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Devices ({filteredDevices.length})
            </h2>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
              {(
                [
                  ["all", "All"],
                  ["up", "Up"],
                  ["down", "Down"],
                  ["snmp", "SNMPv2c"],
                  ["disabled", "Disabled"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    statusFilter === val
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-60">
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
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <th className="px-5 py-3">Device</th>
                <th className="px-3 py-3">Probe</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Latency</th>
                <th className="px-3 py-3">CPU / Mem</th>
                <th className="px-3 py-3">Ports</th>
                <th className="px-3 py-3">Traffic</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDevices.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-xs text-slate-400"
                  >
                    No devices match the current filter.
                  </td>
                </tr>
              ) : (
                filteredDevices.map((dev) => {
                  const site = siteMap.get(dev.siteId);
                  const tel = telemetryMap.get(dev.id);
                  const mode = dev.monitorMode ?? "icmp";
                  const isProbing = probingDeviceId === dev.id;

                  return (
                    <tr
                      key={dev.id}
                      onClick={() => setDetailDevice(dev)}
                      className="cursor-pointer transition hover:bg-indigo-50/40 dark:hover:bg-indigo-500/10"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <DeviceTypeIcon type={dev.type} className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {dev.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {dev.primaryIp} • {site?.code ?? "—"} •{" "}
                              {DEVICE_TYPE_LABELS[dev.type]}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {MONITOR_MODE_LABELS[mode]}
                        </span>
                        {mode === "icmp_snmp" && tel && (
                          <p
                            className={`mt-0.5 text-[10px] font-semibold ${
                              tel.snmpStatus === "ok"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            SNMP: {tel.snmpStatus.toUpperCase()}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <DeviceStatusBadge status={dev.status} />
                        {dev.uptimeText && (
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {dev.uptimeText}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono font-medium text-slate-700 dark:text-slate-200">
                        {tel?.pingMs !== null && tel?.pingMs !== undefined
                          ? `${tel.pingMs} ms`
                          : "—"}
                      </td>
                      <td className="px-3 py-3">
                        {tel && tel.snmpStatus === "ok" ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="w-7 font-mono text-[10px] text-slate-500">
                                {tel.cpuPercent}%
                              </span>
                              <MetricBar value={tel.cpuPercent} />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="w-7 font-mono text-[10px] text-slate-500">
                                {tel.memPercent}%
                              </span>
                              <MetricBar value={tel.memPercent} />
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600 dark:text-slate-300">
                        {tel && tel.portsTotal > 0
                          ? `${tel.portsUp}/${tel.portsTotal}`
                          : "—"}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px]">
                        {tel && tel.snmpStatus === "ok" ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                              <ArrowDownLeft className="h-3 w-3" />
                              {tel.trafficInMbps} Mbps
                            </div>
                            <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <ArrowUpRight className="h-3 w-3" />
                              {tel.trafficOutMbps} Mbps
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td
                        className="px-5 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailDevice(dev)}
                            title="Inspect monitoring details"
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                          >
                            <Eye className="h-3 w-3" />
                            Detail
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                disabled={isProbing || mode === "disabled"}
                                onClick={() => void handleProbeOne(dev.id)}
                                title="Probe now"
                                className="rounded-lg border border-slate-200 p-1.5 text-emerald-600 hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-40 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                              >
                                <Play
                                  className={`h-3.5 w-3.5 ${isProbing ? "animate-pulse" : ""}`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => openConfigModal(dev)}
                                title="Configure monitor probe"
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                              >
                                <Sliders className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openDeviceDrawer(dev.id, "credentials")
                            }
                            title="Open device credentials"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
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

      {/* Add Widget Modal (Pick Widget Type + Target Device + Range) */}
      {widgetPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleConfirmAddWidget}
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Add Monitoring Widget
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWidgetPickerOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* Step 1: Select Widget Type */}
              <div className="space-y-3">
                {(["Graph", "KPI", "Alerts"] as const).map((cat) => (
                  <div key={cat} className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {cat}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {WIDGET_CATALOG.filter((w) => w.category === cat).map(
                        (item) => {
                          const Icon = item.icon;
                          const selected = pickerType === item.type;
                          return (
                            <button
                              key={item.type}
                              type="button"
                              onClick={() => handleSelectPickerType(item.type)}
                              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                                selected
                                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-500/15 dark:text-indigo-200"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <Icon className="h-4 w-4 shrink-0" />
                                {item.title}
                              </span>
                              {selected && (
                                <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                              )}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Step 2: Select Target Device */}
              <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Target Device
                  </label>
                  <select
                    value={pickerDeviceId}
                    onChange={(e) => {
                      setPickerDeviceId(e.target.value);
                      setPickerIfIndex("all");
                      setPickerInterfaces([]);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="aggregate">
                      {selectedCatalogItem && !selectedCatalogItem.allowsIcmpOnly
                        ? "All SNMP Devices (Aggregate)"
                        : "All Devices (Aggregate)"}
                    </option>
                    {eligiblePickerDevices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.primaryIp}) — {DEVICE_TYPE_LABELS[d.type]}
                      </option>
                    ))}
                  </select>
                  {selectedCatalogItem &&
                    !selectedCatalogItem.allowsIcmpOnly &&
                    eligiblePickerDevices.length < siteScopedDevices.length && (
                      <p className="mt-1 text-[11px] text-slate-400">
                        {eligiblePickerDevices.length === 0
                          ? "No SNMP devices available — ICMP-only devices are hidden for this widget."
                          : "ICMP-only devices are hidden for this widget."}
                      </p>
                    )}
                </div>

                {pickerType === "graph_traffic" &&
                  pickerDeviceId !== "aggregate" && (
                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Interface
                      </label>
                      <select
                        value={pickerIfIndex}
                        onChange={(e) => setPickerIfIndex(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="all">All Interfaces (Total)</option>
                        {pickerInterfaces.map((iface) => (
                          <option key={iface.if_index} value={iface.if_index}>
                            {iface.name}
                            {iface.alias ? ` — ${iface.alias}` : ""} [
                            {iface.oper_status.toUpperCase()}
                            {iface.speed_mbps > 0
                              ? ` • ${
                                  iface.speed_mbps >= 1000
                                    ? `${iface.speed_mbps / 1000}G`
                                    : `${iface.speed_mbps}M`
                                }`
                              : ""}
                            ]
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                {selectedCatalogItem?.isGraph && (
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Default Time Range
                    </label>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {TIME_RANGE_OPTIONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setPickerRange(r)}
                          className={`rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                            pickerRange === r
                              ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/15 dark:text-indigo-200"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setWidgetPickerOpen(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to Dashboard
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Per-Device Detailed Monitoring Modal */}
      <DeviceMonitoringDetailModal
        device={detailDevice}
        onClose={() => setDetailDevice(null)}
        onConfigureProbe={(dev) => openConfigModal(dev)}
        disableEscape={configDevice !== null}
      />

      {/* Configure Per-Device Probe Modal */}
      {configDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSaveDeviceMonitor}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Probe Settings
                </h2>
                <p className="font-mono text-[11px] text-slate-500">
                  {configDevice.name} ({configDevice.primaryIp})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigDevice(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Monitor Mode
                </label>
                <select
                  value={cfgMode}
                  onChange={(e) => setCfgMode(e.target.value as MonitorMode)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="icmp_snmp">ICMP + SNMPv2c</option>
                  <option value="icmp">ICMP Ping Only</option>
                  <option value="tcp">TCP Port Probe</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>

              {cfgMode === "icmp_snmp" && (
                <>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      SNMPv2c Community Override{" "}
                      {configDevice.hasCustomSnmpCommunity
                        ? "(Custom set)"
                        : "(Using global default)"}
                    </label>
                    <input
                      type="password"
                      value={cfgSnmpCommunity}
                      onChange={(e) => {
                        setCfgSnmpCommunity(e.target.value);
                        if (e.target.value) setCfgClearSnmp(false);
                      }}
                      placeholder="Leave blank to keep current"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  {configDevice.hasCustomSnmpCommunity && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={cfgClearSnmp}
                        onChange={(e) => setCfgClearSnmp(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                      />
                      Revert to global default community
                    </label>
                  )}
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      SNMP UDP Port
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="65535"
                      value={cfgSnmpPort}
                      onChange={(e) => setCfgSnmpPort(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </>
              )}

              {cfgMode === "tcp" && (
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    TCP Port
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={cfgTcpPort}
                    onChange={(e) => setCfgTcpPort(e.target.value)}
                    placeholder="22 / 443 / 8291"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfigDevice(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Save Probe
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
