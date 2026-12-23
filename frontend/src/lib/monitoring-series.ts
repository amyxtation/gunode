import type { Device, DeviceTelemetry } from "@/types/network";

export type TimeRangeKey = "5M" | "15M" | "30M" | "1H" | "6H" | "24H" | "7D";

export const TIME_RANGE_OPTIONS: TimeRangeKey[] = [
  "5M",
  "15M",
  "30M",
  "1H",
  "6H",
  "24H",
  "7D",
];

export interface MetricPoint {
  label: string;
  v1: number;
  v2?: number;
}

export interface DeviceGraphBundle {
  traffic: MetricPoint[]; // v1 = Inbound Mbps, v2 = Outbound Mbps
  compute: MetricPoint[]; // v1 = CPU %, v2 = RAM %
  latency: MetricPoint[]; // v1 = Ping ms
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function seededWave(seed: number, index: number, total: number): number {
  const phase = (seed % 360) * (Math.PI / 180);
  const t = (index / Math.max(1, total - 1)) * Math.PI * 2;
  const primary = Math.sin(t * 1.4 + phase) * 0.55;
  const harmonic = Math.cos(t * 3.1 + phase * 1.7) * 0.28;
  const micro = Math.sin(index * 1.9 + (seed % 17)) * 0.17;
  return primary + harmonic + micro;
}

function buildTimeLabels(range: TimeRangeKey, count: number, anchorIso: string): string[] {
  const parsed = anchorIso ? Date.parse(anchorIso) : Number.NaN;
  const endMs = Number.isNaN(parsed)
    ? Date.parse("2026-12-21T12:00:00+07:00")
    : parsed;

  const spanMinutes: Record<TimeRangeKey, number> = {
    "5M": 5,
    "15M": 15,
    "30M": 30,
    "1H": 60,
    "6H": 360,
    "24H": 1440,
    "7D": 10080,
  };

  const totalMs = spanMinutes[range] * 60 * 1000;
  const stepMs = totalMs / Math.max(1, count - 1);

  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(endMs - (count - 1 - idx) * stepMs);
    if (range === "7D") {
      return new Intl.DateTimeFormat("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
    }
    if (range === "5M") {
      return new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(d);
    }
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  });
}

export function buildDeviceGraphs(
  device: Device | null,
  telemetry: DeviceTelemetry | null,
  aggregateDevices: Device[],
  telemetryMap: Map<string, DeviceTelemetry>,
  range: TimeRangeKey,
  anchorIso: string
): DeviceGraphBundle {
  const pointCount = 24;
  const labels = buildTimeLabels(range, pointCount, anchorIso);

  // Aggregate mode across selected site(s)
  if (!device) {
    const activeTels = aggregateDevices
      .filter((d) => d.status === "up")
      .map((d) => telemetryMap.get(d.id))
      .filter((t): t is DeviceTelemetry => Boolean(t));

    const totalIn = activeTels.reduce((a, t) => a + t.trafficInMbps, 0);
    const totalOut = activeTels.reduce((a, t) => a + t.trafficOutMbps, 0);
    const avgCpu =
      activeTels.length > 0
        ? activeTels.reduce((a, t) => a + t.cpuPercent, 0) / activeTels.length
        : 0;
    const avgMem =
      activeTels.length > 0
        ? activeTels.reduce((a, t) => a + t.memPercent, 0) / activeTels.length
        : 0;
    const avgPing =
      activeTels.length > 0
        ? activeTels.reduce((a, t) => a + (t.pingMs ?? 0), 0) /
          activeTels.length
        : 0;

    const seed = hashSeed(`agg-${range}-${aggregateDevices.length}`);

    return {
      traffic: labels.map((label, i) => {
        const isLast = i === pointCount - 1;
        const w = seededWave(seed, i, pointCount);
        return {
          label,
          v1: isLast
            ? Number(totalIn.toFixed(1))
            : Number(Math.max(10, totalIn * (1 + w * 0.22)).toFixed(1)),
          v2: isLast
            ? Number(totalOut.toFixed(1))
            : Number(Math.max(8, totalOut * (1 + w * 0.19 - 0.04)).toFixed(1)),
        };
      }),
      compute: labels.map((label, i) => {
        const isLast = i === pointCount - 1;
        const w = seededWave(seed + 11, i, pointCount);
        return {
          label,
          v1: isLast
            ? Math.round(avgCpu)
            : Math.min(98, Math.max(4, Math.round(avgCpu + w * 10))),
          v2: isLast
            ? Math.round(avgMem)
            : Math.min(98, Math.max(10, Math.round(avgMem + w * 6))),
        };
      }),
      latency: labels.map((label, i) => {
        const isLast = i === pointCount - 1;
        const w = seededWave(seed + 29, i, pointCount);
        return {
          label,
          v1: isLast
            ? Number(avgPing.toFixed(1))
            : Number(Math.max(0.3, avgPing * (1 + w * 0.28)).toFixed(1)),
        };
      }),
    };
  }

  // Single device mode
  const seed = hashSeed(`${device.id}-${range}`);
  const isDown = device.status === "down";
  const baseIn = telemetry?.trafficInMbps ?? (isDown ? 0 : 48);
  const baseOut = telemetry?.trafficOutMbps ?? (isDown ? 0 : 32);
  const baseCpu = telemetry?.cpuPercent ?? (isDown ? 0 : 20);
  const baseMem = telemetry?.memPercent ?? (isDown ? 0 : 38);
  const basePing = telemetry?.pingMs ?? (isDown ? 0 : 1.4);

  // If device is currently down, show healthy history then drop to 0 in the last 4 intervals
  const downCutoff = pointCount - 4;
  const fallbackIn = baseIn || 95;
  const fallbackOut = baseOut || 62;
  const fallbackCpu = baseCpu || 24;
  const fallbackMem = baseMem || 42;
  const fallbackPing = basePing || 2.8;

  return {
    traffic: labels.map((label, i) => {
      if (isDown && i >= downCutoff) {
        return { label, v1: 0, v2: 0 };
      }
      const isLast = i === pointCount - 1;
      const w = seededWave(seed, i, pointCount);
      const refIn = isDown ? fallbackIn : baseIn;
      const refOut = isDown ? fallbackOut : baseOut;
      return {
        label,
        v1: isLast
          ? Number(refIn.toFixed(1))
          : Number(Math.max(0.5, refIn * (1 + w * 0.28)).toFixed(1)),
        v2: isLast
          ? Number(refOut.toFixed(1))
          : Number(Math.max(0.4, refOut * (1 + w * 0.24)).toFixed(1)),
      };
    }),
    compute: labels.map((label, i) => {
      if (isDown && i >= downCutoff) {
        return { label, v1: 0, v2: 0 };
      }
      const isLast = i === pointCount - 1;
      const w = seededWave(seed + 13, i, pointCount);
      const refCpu = isDown ? fallbackCpu : baseCpu;
      const refMem = isDown ? fallbackMem : baseMem;
      return {
        label,
        v1: isLast
          ? Math.round(refCpu)
          : Math.min(99, Math.max(3, Math.round(refCpu + w * 12))),
        v2: isLast
          ? Math.round(refMem)
          : Math.min(99, Math.max(8, Math.round(refMem + w * 6))),
      };
    }),
    latency: labels.map((label, i) => {
      if (isDown && i >= downCutoff) {
        return { label, v1: 0 };
      }
      const isLast = i === pointCount - 1;
      const w = seededWave(seed + 37, i, pointCount);
      const refPing = isDown ? fallbackPing : basePing;
      return {
        label,
        v1: isLast
          ? Number(refPing.toFixed(1))
          : Number(Math.max(0.3, refPing * (1 + w * 0.35)).toFixed(1)),
      };
    }),
  };
}
