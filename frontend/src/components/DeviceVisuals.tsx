"use client";

import React from "react";
import {
  HardDrive,
  Network,
  Router,
  Server,
  Shield,
  Wifi,
} from "lucide-react";
import type { DeviceStatus, DeviceType, IpStatus } from "@/types/network";

export const DEVICE_TYPE_LABELS: Record<DeviceType, string> = {
  router: "Router",
  switch: "Switch",
  server: "Server",
  nas: "NAS",
  ap: "Access Point",
  firewall: "Firewall",
};

export function DeviceTypeIcon({
  type,
  className = "h-4 w-4",
}: {
  type: DeviceType;
  className?: string;
}) {
  switch (type) {
    case "router":
      return <Router className={className} />;
    case "switch":
      return <Network className={className} />;
    case "server":
      return <Server className={className} />;
    case "nas":
      return <HardDrive className={className} />;
    case "ap":
      return <Wifi className={className} />;
    case "firewall":
      return <Shield className={className} />;
  }
}

export function DeviceStatusBadge({
  status,
  compact = false,
}: {
  status: DeviceStatus;
  compact?: boolean;
}) {
  if (status === "up") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/25">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        {!compact && "Online"}
      </span>
    );
  }
  if (status === "down") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/30">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500 status-down-pulse" />
        {!compact && "Offline"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/25">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      {!compact && "Unknown"}
    </span>
  );
}

export function IpStatusBadge({ status }: { status: IpStatus }) {
  const styles: Record<IpStatus, string> = {
    available:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
    used: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400",
    reserved:
      "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400",
    dhcp: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400",
  };

  const labels: Record<IpStatus, string> = {
    available: "Available",
    used: "Used",
    reserved: "Reserved",
    dhcp: "DHCP",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export function formatTimestamp(iso: string): string {
  if (!iso) return "—";
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return iso;
  }
}
