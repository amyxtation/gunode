"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { LineChart, Radio } from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { apiRequest } from "@/lib/api";
import { MinimalMetricChart } from "@/components/monitoring/MinimalMetricChart";
import {
  buildDeviceGraphs,
  TIME_RANGE_OPTIONS,
  type MetricPoint,
  type TimeRangeKey,
} from "@/lib/monitoring-series";

interface RawMetricSnapshot {
  polled_at: string;
  ping_ms?: number | string | null;
  cpu_percent?: number;
  mem_percent?: number;
  traffic_in_mbps?: number | string;
  traffic_out_mbps?: number | string;
  in_mbps?: number | string;
  out_mbps?: number | string;
}

interface LivePingResponse {
  ok: boolean;
  up: boolean;
  ping_ms: number | null;
  timestamp: string;
}

export type GraphWidgetType =
  | "graph_traffic"
  | "graph_compute"
  | "graph_latency"
  | "graph_all";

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

export function MonitoringGraphWidget({
  type,
  deviceId,
  ifIndex,
  ifLabel,
  timeRange,
  onChangeTimeRange,
}: {
  type: GraphWidgetType;
  deviceId: string;
  ifIndex?: number | null;
  ifLabel?: string | null;
  timeRange: TimeRangeKey;
  onChangeTimeRange?: (next: TimeRangeKey) => void;
}) {
  const { dataMode, devices, telemetry, librenms, selectedSiteId } =
    useGunode();

  const [snapshots, setSnapshots] = useState<RawMetricSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const hasLoadedRef = useRef(false);

  // Optional 1-second realtime Live Ping mode for single-device Ping Latency widgets
  const [livePingActive, setLivePingActive] = useState(false);
  const [livePingPoints, setLivePingPoints] = useState<MetricPoint[]>([]);
  const [livePingDown, setLivePingDown] = useState(false);
  const liveInFlight = useRef(false);

  const targetDevice = useMemo(() => {
    if (deviceId === "aggregate") return null;
    return devices.find((d) => d.id === deviceId) ?? null;
  }, [deviceId, devices]);

  const effectiveDeviceId = targetDevice ? targetDevice.id : "aggregate";
  const isSpecificInterface =
    type === "graph_traffic" &&
    effectiveDeviceId !== "aggregate" &&
    ifIndex !== undefined &&
    ifIndex !== null;

  useEffect(() => {
    if (dataMode !== "api") return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      const endpoint = isSpecificInterface
        ? `/monitoring/devices/${effectiveDeviceId}/interfaces/${ifIndex}/metrics?range=${timeRange}`
        : effectiveDeviceId === "aggregate"
          ? `/monitoring/metrics?range=${timeRange}&site_id=${encodeURIComponent(selectedSiteId)}`
          : `/monitoring/devices/${effectiveDeviceId}/metrics?range=${timeRange}`;

      apiRequest<{ snapshots: RawMetricSnapshot[] }>(endpoint)
        .then((res) => {
          if (!cancelled) {
            hasLoadedRef.current = true;
            setSnapshots(res.snapshots ?? []);
          }
        })
        .catch(() => {
          if (!cancelled && !hasLoadedRef.current) setSnapshots([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    dataMode,
    effectiveDeviceId,
    isSpecificInterface,
    ifIndex,
    timeRange,
    selectedSiteId,
    librenms.lastSyncAt,
  ]);

  // 1-second realtime Live Ping stream for Ping Latency widget
  useEffect(() => {
    if (
      !livePingActive ||
      type !== "graph_latency" ||
      effectiveDeviceId === "aggregate" ||
      dataMode !== "api"
    ) {
      return;
    }
    let cancelled = false;

    const tick = () => {
      if (cancelled || liveInFlight.current) return;
      liveInFlight.current = true;
      apiRequest<LivePingResponse>(
        `/monitoring/devices/${effectiveDeviceId}/live-ping`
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
          setLivePingDown(!res.up);
          setLivePingPoints((prev) => {
            const next = [...prev, { label, v1: val }];
            return next.length > 60 ? next.slice(-60) : next;
          });
        })
        .catch(() => {
          // Ignore transient error
        })
        .finally(() => {
          liveInFlight.current = false;
        });
    };

    const initTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);

    return () => {
      cancelled = true;
      liveInFlight.current = false;
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
    };
  }, [livePingActive, type, effectiveDeviceId, dataMode]);

  const series = useMemo(() => {
    if (dataMode !== "api") {
      const telMap = new Map(telemetry.map((t) => [t.deviceId, t]));
      const tel = targetDevice ? telMap.get(targetDevice.id) ?? null : null;
      return buildDeviceGraphs(
        targetDevice,
        tel,
        devices,
        telMap,
        timeRange,
        librenms.lastSyncAt
      );
    }

    const padded =
      snapshots.length === 1 ? [snapshots[0], snapshots[0]] : snapshots;

    const traffic: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: Number(s.in_mbps ?? s.traffic_in_mbps ?? 0),
      v2: Number(s.out_mbps ?? s.traffic_out_mbps ?? 0),
    }));
    const compute: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1: Number(s.cpu_percent ?? 0),
      v2: Number(s.mem_percent ?? 0),
    }));
    const latency: MetricPoint[] = padded.map((s) => ({
      label: formatChartTime(s.polled_at, timeRange),
      v1:
        s.ping_ms !== undefined && s.ping_ms !== null ? Number(s.ping_ms) : 0,
    }));

    return { traffic, compute, latency };
  }, [
    dataMode,
    snapshots,
    targetDevice,
    devices,
    telemetry,
    timeRange,
    librenms.lastSyncAt,
  ]);

  const activeLatency = useMemo<MetricPoint[]>(() => {
    if (!livePingActive) return series.latency;
    if (livePingPoints.length === 1) {
      return [livePingPoints[0], livePingPoints[0]];
    }
    return livePingPoints;
  }, [livePingActive, livePingPoints, series.latency]);

  const downNotice =
    livePingActive && livePingDown
      ? `${targetDevice?.name ?? "Device"} — Request timed out.`
      : targetDevice?.status === "down"
        ? `${targetDevice.name} is unreachable (Down).`
        : null;

  const deviceSubtitle = targetDevice
    ? isSpecificInterface
      ? `${targetDevice.name} • ${ifLabel || `if-${ifIndex}`}`
      : `${targetDevice.name} (${targetDevice.primaryIp})`
    : "All Devices (Aggregate)";

  const supportsLivePing =
    type === "graph_latency" &&
    effectiveDeviceId !== "aggregate" &&
    dataMode === "api";

  const rangeControls = onChangeTimeRange && (
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className="truncate font-mono text-[10px] font-medium text-slate-400">
        {livePingActive
          ? `${deviceSubtitle} • LIVE 1s`
          : loading
            ? "Refreshing..."
            : deviceSubtitle}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {supportsLivePing && (
          <button
            type="button"
            onClick={() => {
              setLivePingPoints([]);
              setLivePingDown(false);
              setLivePingActive((v) => !v);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
              livePingActive
                ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-300"
                : "border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
            }`}
          >
            <Radio
              className={`h-2.5 w-2.5 ${livePingActive ? "animate-pulse" : ""}`}
            />
            1s
          </button>
        )}
        <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 text-[10px] dark:bg-slate-800">
          {TIME_RANGE_OPTIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                if (livePingActive) setLivePingActive(false);
                onChangeTimeRange(r);
              }}
              className={`rounded px-1.5 py-0.5 font-mono font-semibold transition ${
                !livePingActive && timeRange === r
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
  );

  const isIcmpOnlyDevice =
    targetDevice !== null && (targetDevice.monitorMode ?? "icmp") !== "icmp_snmp";

  if (type === "graph_all") {
    return (
      <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <LineChart className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate">
            Telemetry — {targetDevice ? targetDevice.name : "All Devices"}
          </span>
        </div>
        {rangeControls}
        <div
          className={`grid grid-cols-1 gap-3 ${
            isIcmpOnlyDevice ? "" : "lg:grid-cols-3"
          }`}
        >
          {!isIcmpOnlyDevice && (
            <>
              <MinimalMetricChart
                title="Traffic"
                data={series.traffic}
                primary={{ label: "In", color: "#4f46e5", unit: "Mbps" }}
                secondary={{ label: "Out", color: "#10b981", unit: "Mbps" }}
                downNotice={downNotice}
              />
              <MinimalMetricChart
                title="CPU & Memory"
                data={series.compute}
                primary={{ label: "CPU", color: "#f59e0b", unit: "%" }}
                secondary={{ label: "Mem", color: "#0ea5e9", unit: "%" }}
                fixedMax={100}
                downNotice={downNotice}
              />
            </>
          )}
          <MinimalMetricChart
            title="Ping Latency"
            data={series.latency}
            primary={{ label: "RTT", color: "#6366f1", unit: "ms" }}
            downNotice={downNotice}
          />
        </div>
      </div>
    );
  }

  if (
    isIcmpOnlyDevice &&
    (type === "graph_traffic" || type === "graph_compute")
  ) {
    return (
      <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {rangeControls}
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {type === "graph_traffic"
              ? "Network Traffic unavailable"
              : "CPU & Memory unavailable"}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {(targetDevice.monitorMode ?? "icmp") === "icmp"
              ? `${targetDevice.name} is monitored via ICMP Ping only.`
              : `SNMPv2c telemetry is not enabled on ${targetDevice.name}.`}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      {rangeControls}
      {type === "graph_traffic" && (
        <MinimalMetricChart
          embedded
          title={
            isSpecificInterface
              ? `Traffic — ${ifLabel || `if-${ifIndex}`}`
              : "Network Traffic"
          }
          data={series.traffic}
          primary={{ label: "Inbound", color: "#4f46e5", unit: "Mbps" }}
          secondary={{ label: "Outbound", color: "#10b981", unit: "Mbps" }}
          downNotice={downNotice}
        />
      )}
      {type === "graph_compute" && (
        <MinimalMetricChart
          embedded
          title="CPU & Memory"
          data={series.compute}
          primary={{ label: "CPU", color: "#f59e0b", unit: "%" }}
          secondary={{ label: "Memory", color: "#0ea5e9", unit: "%" }}
          fixedMax={100}
          downNotice={downNotice}
        />
      )}
      {type === "graph_latency" && (
        <MinimalMetricChart
          embedded
          title={livePingActive ? "Ping Latency (Live 1s)" : "Ping Latency"}
          data={activeLatency}
          primary={{ label: "RTT", color: "#6366f1", unit: "ms" }}
          downNotice={downNotice}
        />
      )}
    </div>
  );
}
