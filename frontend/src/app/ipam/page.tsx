"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Grid3x3,
  Plus,
  Search,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { IpStatusBadge } from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import { generateHostSlots, parseCidr } from "@/lib/ip-utils";
import type { IpAddress, IpStatus } from "@/types/network";

export default function IpamPage() {
  const {
    hydrated,
    sites,
    subnets,
    devices,
    ipAddresses,
    selectedSiteId,
    canEdit,
    isAdmin,
    openDeviceDrawer,
    addSubnet,
    deleteSubnet,
    allocateIp,
    releaseIp,
  } = useGunode();

  const visibleSites = useMemo(() => {
    if (selectedSiteId === "all") return sites;
    return sites.filter((s) => s.id === selectedSiteId);
  }, [sites, selectedSiteId]);

  const visibleSubnets = useMemo(() => {
    if (selectedSiteId === "all") return subnets;
    return subnets.filter((s) => s.siteId === selectedSiteId);
  }, [subnets, selectedSiteId]);

  const [activeSubnetId, setActiveSubnetId] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"all" | IpStatus>("all");
  const [ipQuery, setIpQuery] = useState("");

  const [selectedSlotIp, setSelectedSlotIp] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<"allocate" | "detail">("allocate");
  const [allocDeviceId, setAllocDeviceId] = useState<string>("");
  const [allocStatus, setAllocStatus] = useState<IpStatus>("used");
  const [allocLabel, setAllocLabel] = useState<string>("");
  const [allocError, setAllocError] = useState<string | null>(null);

  const [showAddSubnet, setShowAddSubnet] = useState(false);
  const [subSiteId, setSubSiteId] = useState(sites[0]?.id ?? "");
  const [subName, setSubName] = useState("");
  const [subVlan, setSubVlan] = useState("");
  const [subCidr, setSubCidr] = useState("");
  const [subGateway, setSubGateway] = useState("");
  const [subDns, setSubDns] = useState("1.1.1.1, 8.8.8.8");
  const [subError, setSubError] = useState<string | null>(null);

  const effectiveSubnetId = useMemo(() => {
    if (visibleSubnets.length === 0) return "";
    if (visibleSubnets.some((s) => s.id === activeSubnetId)) {
      return activeSubnetId;
    }
    return visibleSubnets[0].id;
  }, [visibleSubnets, activeSubnetId]);

  const activeSubnet = useMemo(
    () => visibleSubnets.find((s) => s.id === effectiveSubnetId) ?? null,
    [visibleSubnets, effectiveSubnetId]
  );

  const hostSlots = useMemo(() => {
    if (!activeSubnet) return [];
    return generateHostSlots(activeSubnet.cidr);
  }, [activeSubnet]);

  const subnetIpMap = useMemo(() => {
    const map = new Map<string, IpAddress>();
    if (!activeSubnet) return map;
    for (const record of ipAddresses) {
      if (record.subnetId === activeSubnet.id) {
        map.set(record.ipAddress, record);
      }
    }
    return map;
  }, [activeSubnet, ipAddresses]);

  const deviceMap = useMemo(
    () => new Map(devices.map((d) => [d.id, d])),
    [devices]
  );

  const summaryCounts = useMemo(() => {
    let used = 0;
    let reserved = 0;
    let dhcp = 0;
    for (const slot of hostSlots) {
      const rec = subnetIpMap.get(slot.ip);
      if (rec?.status === "used") used++;
      else if (rec?.status === "reserved") reserved++;
      else if (rec?.status === "dhcp") dhcp++;
    }
    const available = Math.max(0, hostSlots.length - used - reserved - dhcp);
    return { total: hostSlots.length, available, used, reserved, dhcp };
  }, [hostSlots, subnetIpMap]);

  const selectedRecord = selectedSlotIp
    ? subnetIpMap.get(selectedSlotIp) ?? null
    : null;

  const handleSlotClick = (ip: string) => {
    const record = subnetIpMap.get(ip);
    setSelectedSlotIp(ip);
    setAllocError(null);
    if (!record || record.status === "available") {
      setModalMode("allocate");
      setAllocDeviceId("");
      setAllocStatus("used");
      setAllocLabel("");
    } else {
      setModalMode("detail");
      setAllocDeviceId(record.deviceId ?? "");
      setAllocStatus(record.status);
      setAllocLabel(record.label ?? "");
    }
  };

  const handleSaveAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubnet || !selectedSlotIp) return;
    const res = await allocateIp({
      subnetId: activeSubnet.id,
      ipAddress: selectedSlotIp,
      deviceId: allocDeviceId || null,
      status: allocStatus,
      label: allocLabel.trim() || undefined,
    });
    if (!res.ok) {
      setAllocError(res.error ?? "Failed to allocate IP.");
      return;
    }
    setSelectedSlotIp(null);
  };

  const handleCreateSubnet = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubError(null);
    const res = await addSubnet({
      siteId: subSiteId,
      name: subName.trim(),
      vlanId: subVlan ? Number(subVlan) : null,
      cidr: subCidr.trim(),
      gateway: subGateway.trim(),
      dnsServers: subDns.trim() || undefined,
    });
    if (!res.ok) {
      setSubError(res.error ?? "Invalid subnet format.");
      return;
    }
    setSubName("");
    setSubVlan("");
    setSubCidr("");
    setSubGateway("");
    setShowAddSubnet(false);
  };

  if (!hydrated) {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200 lg:col-span-4 dark:bg-slate-800" />
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200 lg:col-span-8 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            IPAM
          </h1>
          <InfoTooltip text="Click green slots to allocate an IP, or red/amber slots to inspect and release." />
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={sites.length === 0}
            title={sites.length === 0 ? "Create a site first" : "Add subnet"}
            onClick={() => {
              setSubSiteId(
                selectedSiteId !== "all"
                  ? selectedSiteId
                  : sites[0]?.id ?? ""
              );
              setSubError(null);
              setShowAddSubnet(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
            Add Subnet
          </button>
        )}
      </div>

      {/* Two-Column Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Subnets grouped by Site */}
        <div className="space-y-4 lg:col-span-4 xl:col-span-3">
          {visibleSites.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
              Add a site first to create subnets.
            </div>
          ) : (
            visibleSites.map((site) => {
              const siteSubs = visibleSubnets.filter((s) => s.siteId === site.id);
              return (
                <div
                  key={site.id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="mb-2.5 flex items-center justify-between px-1">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {site.name}
                    </h2>
                    <span className="font-mono text-[11px] text-slate-400">
                      {siteSubs.length} VLAN
                    </span>
                  </div>

                  {siteSubs.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-400 dark:border-slate-800">
                      No subnets yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {siteSubs.map((sub) => {
                        const parsed = parseCidr(sub.cidr);
                        const total = parsed?.totalUsable ?? 254;
                        const usedCount = ipAddresses.filter(
                          (ip) => ip.subnetId === sub.id && ip.status === "used"
                        ).length;
                        const pct = Math.round((usedCount / total) * 100);
                        const isActive = sub.id === effectiveSubnetId;

                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setActiveSubnetId(sub.id)}
                            className={`w-full rounded-xl border p-3 text-left transition ${
                              isActive
                                ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/20 dark:border-indigo-500/70 dark:bg-indigo-500/10"
                                : "border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800/30 dark:hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                                {sub.name}
                              </p>
                              {sub.vlanId && (
                                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400">
                                  V{sub.vlanId}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 font-mono text-xs font-medium text-slate-600 dark:text-slate-300">
                              {sub.cidr}
                            </p>
                            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                              <span>
                                {usedCount}/{total} used
                              </span>
                              <span className="font-mono font-semibold">{pct}%</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                              <div
                                className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                                style={{
                                  width: `${Math.min(100, Math.max(usedCount > 0 ? 3 : 0, pct))}%`,
                                }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right: Visual IP Grid */}
        <div className="lg:col-span-8 xl:col-span-9">
          {!activeSubnet ? (
            <div className="flex h-80 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <Grid3x3 className="h-9 w-9 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                No subnet selected
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {activeSubnet.name}
                    </h2>
                    <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                      {activeSubnet.cidr}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Gateway:{" "}
                      <strong className="font-mono text-slate-700 dark:text-slate-200">
                        {activeSubnet.gateway || "—"}
                      </strong>
                    </span>
                    {activeSubnet.dnsServers && (
                      <span>
                        DNS:{" "}
                        <strong className="font-mono text-slate-700 dark:text-slate-200">
                          {activeSubnet.dnsServers}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void deleteSubnet(activeSubnet.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/30">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      {
                        key: "all",
                        label: `All (${summaryCounts.total})`,
                        dot: "bg-slate-400",
                      },
                      {
                        key: "available",
                        label: `Available (${summaryCounts.available})`,
                        dot: "bg-emerald-500",
                      },
                      {
                        key: "used",
                        label: `Used (${summaryCounts.used})`,
                        dot: "bg-red-500",
                      },
                      {
                        key: "reserved",
                        label: `Reserved (${summaryCounts.reserved})`,
                        dot: "bg-amber-500",
                      },
                      {
                        key: "dhcp",
                        label: `DHCP (${summaryCounts.dhcp})`,
                        dot: "bg-sky-500",
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        statusFilter === item.key
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${item.dot}`} />
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-52">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={ipQuery}
                    onChange={(e) => setIpQuery(e.target.value)}
                    placeholder="Filter IP or host..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="p-5">
                <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10 md:grid-cols-12 xl:grid-cols-16">
                  {hostSlots.map((slot) => {
                    const rec = subnetIpMap.get(slot.ip);
                    const status: IpStatus = rec?.status ?? "available";
                    const dev = rec?.deviceId
                      ? deviceMap.get(rec.deviceId)
                      : undefined;

                    const matchesStatus =
                      statusFilter === "all" || status === statusFilter;
                    const q = ipQuery.trim().toLowerCase();
                    const matchesQuery =
                      !q ||
                      slot.ip.includes(q) ||
                      `.${slot.lastOctet}`.includes(q) ||
                      (dev?.name.toLowerCase().includes(q) ?? false) ||
                      (rec?.label?.toLowerCase().includes(q) ?? false);

                    const dimmed = !matchesStatus || !matchesQuery;

                    const colorClasses: Record<IpStatus, string> = {
                      available:
                        "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20",
                      used: "border-red-300 bg-red-500 text-white hover:bg-red-600 dark:border-red-500/60 dark:bg-red-500/85 dark:hover:bg-red-500",
                      reserved:
                        "border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300",
                      dhcp: "border-sky-200 bg-sky-100 text-sky-800 hover:bg-sky-200 dark:border-sky-500/30 dark:bg-sky-500/20 dark:text-sky-300",
                    };

                    const tooltip =
                      status === "available"
                        ? `${slot.ip} — Available`
                        : `${slot.ip} — ${status.toUpperCase()}${
                            dev ? ` (${dev.name})` : rec?.label ? ` (${rec.label})` : ""
                          }`;

                    return (
                      <button
                        key={slot.ip}
                        type="button"
                        onClick={() => handleSlotClick(slot.ip)}
                        title={tooltip}
                        className={`flex h-9 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold transition ${
                          colorClasses[status]
                        } ${dimmed ? "opacity-20" : "opacity-100"}`}
                      >
                        .{slot.lastOctet}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Allocate / Inspect IP Modal */}
      {selectedSlotIp && activeSubnet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {activeSubnet.name}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <h3 className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {selectedSlotIp}
                  </h3>
                  <IpStatusBadge
                    status={selectedRecord?.status ?? "available"}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSlotIp(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalMode === "detail" && selectedRecord ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-[11px] text-slate-400">Assigned Device</p>
                  {selectedRecord.deviceId &&
                  deviceMap.get(selectedRecord.deviceId) ? (
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {deviceMap.get(selectedRecord.deviceId)?.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const devId = selectedRecord.deviceId!;
                          setSelectedSlotIp(null);
                          openDeviceDrawer(devId, "overview");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Details
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1 font-medium text-slate-700 dark:text-slate-200">
                      {selectedRecord.label || "Unlinked"}
                    </p>
                  )}
                  {selectedRecord.label && selectedRecord.deviceId && (
                    <p className="mt-2 text-[11px] text-slate-500">
                      Label: {selectedRecord.label}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {canEdit ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void releaseIp(selectedRecord.id);
                          setSelectedSlotIp(null);
                        }}
                        className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        Release IP
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalMode("allocate")}
                        className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Edit Allocation
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">Read-only</span>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveAllocation} className="mt-4 space-y-3">
                {allocError && (
                  <div className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {allocError}
                  </div>
                )}

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Status
                  </label>
                  <select
                    value={allocStatus}
                    onChange={(e) => setAllocStatus(e.target.value as IpStatus)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="used">Used</option>
                    <option value="reserved">Reserved</option>
                    <option value="dhcp">DHCP</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Device (optional)
                  </label>
                  <select
                    value={allocDeviceId}
                    onChange={(e) => setAllocDeviceId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">— None —</option>
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.primaryIp})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Label
                  </label>
                  <input
                    type="text"
                    value={allocLabel}
                    onChange={(e) => setAllocLabel(e.target.value)}
                    placeholder="e.g. iDRAC Server 01"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSlotIp(null)}
                    className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canEdit}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Add Subnet Modal */}
      {showAddSubnet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateSubnet}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Add Subnet
              </h2>
              <button
                type="button"
                onClick={() => setShowAddSubnet(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {subError && (
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {subError}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Site
                  </label>
                  <select
                    value={subSiteId}
                    onChange={(e) => setSubSiteId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    VLAN ID
                  </label>
                  <input
                    type="number"
                    value={subVlan}
                    onChange={(e) => setSubVlan(e.target.value)}
                    placeholder="10"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="VLAN 10 - Management"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    CIDR
                  </label>
                  <input
                    type="text"
                    required
                    value={subCidr}
                    onChange={(e) => setSubCidr(e.target.value)}
                    placeholder="10.10.10.0/24"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Gateway
                  </label>
                  <input
                    type="text"
                    required
                    value={subGateway}
                    onChange={(e) => setSubGateway(e.target.value)}
                    placeholder="10.10.10.1"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  DNS Servers
                </label>
                <input
                  type="text"
                  value={subDns}
                  onChange={(e) => setSubDns(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddSubnet(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Save Subnet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
