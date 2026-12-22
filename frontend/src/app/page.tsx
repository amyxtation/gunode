"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Grid3x3,
  KeyRound,
  Link2,
  Network,
  Server,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
  formatTimestamp,
} from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import { parseCidr } from "@/lib/ip-utils";

export default function DashboardPage() {
  const {
    hydrated,
    sites,
    selectedSiteId,
    setSelectedSiteId,
    devices,
    subnets,
    ipAddresses,
    librenms,
    openDeviceDrawer,
  } = useGunode();

  const filteredDevices = useMemo(() => {
    if (selectedSiteId === "all") return devices;
    return devices.filter((d) => d.siteId === selectedSiteId);
  }, [devices, selectedSiteId]);

  const filteredSubnets = useMemo(() => {
    if (selectedSiteId === "all") return subnets;
    return subnets.filter((s) => s.siteId === selectedSiteId);
  }, [subnets, selectedSiteId]);

  const stats = useMemo(() => {
    const totalDevices = filteredDevices.length;
    const onlineDevices = filteredDevices.filter((d) => d.status === "up").length;
    const offlineDevices = filteredDevices.filter(
      (d) => d.status === "down"
    ).length;

    const subnetIds = new Set(filteredSubnets.map((s) => s.id));
    const usedIps = ipAddresses.filter(
      (ip) => subnetIds.has(ip.subnetId) && ip.status === "used"
    ).length;
    const totalCapacity = filteredSubnets.reduce((acc, sub) => {
      const parsed = parseCidr(sub.cidr);
      return acc + (parsed?.totalUsable ?? 254);
    }, 0);
    const ipUtilization =
      totalCapacity > 0 ? Math.round((usedIps / totalCapacity) * 100) : 0;

    return {
      totalDevices,
      onlineDevices,
      offlineDevices,
      usedIps,
      totalCapacity,
      ipUtilization,
    };
  }, [filteredDevices, filteredSubnets, ipAddresses]);

  const recentIssues = useMemo(() => {
    return filteredDevices.filter((d) => d.status === "down").slice(0, 5);
  }, [filteredDevices]);

  if (!hydrated) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="h-44 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-44 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Dashboard
          </h1>
          <span className="hidden rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500 sm:inline dark:bg-slate-800 dark:text-slate-400">
            Last sync: {formatTimestamp(librenms.lastSyncAt)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/topology"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Network className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Topology
          </Link>
          <Link
            href="/ipam"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Grid3x3 className="h-4 w-4" />
            IPAM
          </Link>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Devices
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Server className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900 dark:text-white">
              {stats.totalDevices}
            </span>
            <span className="text-xs text-slate-400">tracked</span>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-white p-5 shadow-xs dark:border-emerald-500/20 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Online
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats.onlineDevices}
            </span>
            <span className="text-xs font-medium text-emerald-600/80 dark:text-emerald-400/80">
              {stats.totalDevices > 0
                ? `${Math.round((stats.onlineDevices / stats.totalDevices) * 100)}%`
                : "0%"}
            </span>
          </div>
        </div>

        <div
          className={`rounded-2xl border bg-white p-5 shadow-xs dark:bg-slate-900 ${
            stats.offlineDevices > 0
              ? "border-red-200 dark:border-red-500/30"
              : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
              Offline / Alert
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className={`font-mono text-3xl font-bold ${
                stats.offlineDevices > 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {stats.offlineDevices}
            </span>
            <span className="text-xs text-slate-400">down</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              IPs Used
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Grid3x3 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900 dark:text-white">
              {stats.usedIps}
            </span>
            <span className="font-mono text-xs text-slate-400">
              / {stats.totalCapacity} ({stats.ipUtilization}%)
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-500"
              style={{
                width: `${Math.min(100, Math.max(stats.usedIps > 0 ? 4 : 0, stats.ipUtilization))}%`,
              }}
            />
          </div>
        </div>
      </section>

      {/* Site Health */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Site Health
            </h2>
            <InfoTooltip text="Online device ratio and uplink status per site." />
          </div>
          <div className="flex items-center gap-3">
            {selectedSiteId !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedSiteId("all")}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
              >
                Show All
              </button>
            )}
            <Link
              href="/sites"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Manage Sites
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {sites.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Building2 className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
              No sites yet
            </p>
            <Link
              href="/sites"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              Add First Site
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sites.map((site) => {
              const siteDevices = devices.filter((d) => d.siteId === site.id);
              const upCount = siteDevices.filter((d) => d.status === "up").length;
              const downCount = siteDevices.filter(
                (d) => d.status === "down"
              ).length;
              const ratio =
                siteDevices.length > 0
                  ? Math.round((upCount / siteDevices.length) * 100)
                  : 100;
              const siteSubnets = subnets.filter((s) => s.siteId === site.id);
              const isSelected = selectedSiteId === site.id;

              return (
                <div
                  key={site.id}
                  className={`rounded-2xl border bg-white p-5 shadow-xs transition dark:bg-slate-900 ${
                    isSelected
                      ? "border-indigo-500 ring-2 ring-indigo-500/15"
                      : "border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                            {site.name}
                          </h3>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {site.code}
                          </span>
                        </div>
                        {site.address && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {site.address}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/sites?site=${site.id}`}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-indigo-400"
                      >
                        Details
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedSiteId(isSelected ? "all" : site.id)
                        }
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          isSelected
                            ? "bg-indigo-600 text-white"
                            : "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        {isSelected ? "Active" : "Focus"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Online Ratio
                      </span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {upCount}/{siteDevices.length} ({ratio}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          downCount > 0 ? "bg-amber-500" : "bg-emerald-500"
                        }`}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-800/60">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link2
                        className={`h-3.5 w-3.5 ${
                          site.gatewayStatus === "timeout"
                            ? "text-red-500"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      />
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {site.networkProvider || site.uplinkLabel || "—"}
                      </span>
                      {site.bandwidthMbps && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400">
                          {site.bandwidthMbps} Mbps
                          {site.bandwidthType ? ` • ${site.bandwidthType}` : ""}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5">
                      {site.publicIp && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {site.publicIp}
                        </span>
                      )}
                      {site.latencyMs !== undefined && (
                        <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {site.latencyMs} ms
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 shadow-2xs dark:bg-slate-900 dark:text-slate-300">
                        {siteSubnets.length} Subnets
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Issues */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400">
              <Activity className="h-4 w-4" />
            </div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent Issues
              </h2>
              <InfoTooltip text="Top 5 currently offline devices. Click a row for details and credentials." />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/monitoring"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Monitoring
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/devices"
              className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
            >
              All Devices
            </Link>
          </div>
        </div>

        {recentIssues.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
              No active issues
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <th className="px-5 py-3">Device</th>
                  <th className="px-4 py-3">Site</th>
                  <th className="px-4 py-3">Management IP</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Downtime</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentIssues.map((device) => {
                  const site = sites.find((s) => s.id === device.siteId);
                  return (
                    <tr
                      key={device.id}
                      onClick={() => openDeviceDrawer(device.id, "overview")}
                      className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
                            <DeviceTypeIcon type={device.type} className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {device.name}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {DEVICE_TYPE_LABELS[device.type]}
                              {device.vendor ? ` • ${device.vendor}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-600 dark:text-slate-300">
                        {site?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-medium text-slate-800 dark:text-slate-200">
                        {device.primaryIp}
                      </td>
                      <td className="px-4 py-3.5">
                        <DeviceStatusBadge status={device.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-red-600 dark:text-red-400">
                        {device.uptimeText ?? "Down"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDeviceDrawer(device.id, "credentials");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-indigo-400"
                        >
                          <KeyRound className="h-3 w-3" />
                          Vault
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
