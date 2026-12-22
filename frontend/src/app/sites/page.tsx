"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Building2,
  Edit3,
  ExternalLink,
  Gauge,
  Globe,
  Grid3x3,
  KeyRound,
  Link2,
  Loader2,
  MapPin,
  Network,
  Plus,
  Radio,
  Search,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
} from "@/components/DeviceVisuals";
import { parseCidr } from "@/lib/ip-utils";
import type { BandwidthType, GatewayStatus, Site } from "@/types/network";

const BANDWIDTH_TYPES: BandwidthType[] = [
  "Broadband",
  "Dedicated",
  "Local Loop",
];

function GatewayStatusPill({
  status,
  latencyMs,
}: {
  status: GatewayStatus;
  latencyMs?: number | null;
}) {
  if (status === "online") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Online
        {latencyMs !== undefined && latencyMs !== null && (
          <span className="font-mono text-[11px]">({latencyMs} ms)</span>
        )}
      </span>
    );
  }
  if (status === "timeout") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/15 dark:text-red-400">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
        Timeout
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-300/60 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
      Unchecked
    </span>
  );
}

function SitesPageContent() {
  const searchParams = useSearchParams();
  const initialQuerySite = searchParams.get("site") ?? "";

  const {
    hydrated,
    sites,
    devices,
    subnets,
    ipAddresses,
    credentials,
    topologies,
    selectedSiteId,
    setSelectedSiteId,
    canEdit,
    isAdmin,
    openDeviceDrawer,
    addSite,
    updateSite,
    deleteSite,
    pingSiteGateway,
  } = useGunode();

  const [pickedSiteId, setPickedSiteId] = useState<string>(initialQuerySite);
  const [search, setSearch] = useState("");
  const [pingingDetailId, setPingingDetailId] = useState<string | null>(null);

  // Add / Edit Site Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<Site | null>(null);
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formAddress, setFormAddress] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formProvider, setFormProvider] = useState("");
  const [formBandwidthMbps, setFormBandwidthMbps] = useState("");
  const [formBandwidthType, setFormBandwidthType] =
    useState<BandwidthType>("Dedicated");
  const [formGatewayIp, setFormGatewayIp] = useState("");
  const [formGatewayStatus, setFormGatewayStatus] =
    useState<GatewayStatus>("unknown");
  const [formLatencyMs, setFormLatencyMs] = useState<number | null>(null);
  const [formPublicIp, setFormPublicIp] = useState("");
  const [pingingModal, setPingingModal] = useState(false);
  const [pingError, setPingError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [deletingSite, setDeletingSite] = useState<Site | null>(null);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.networkProvider ?? "").toLowerCase().includes(q) ||
        (s.publicIp ?? "").toLowerCase().includes(q) ||
        (s.address ?? "").toLowerCase().includes(q)
    );
  }, [sites, search]);

  const effectiveSiteId = useMemo(() => {
    if (sites.length === 0) return "";
    if (pickedSiteId && sites.some((s) => s.id === pickedSiteId)) {
      return pickedSiteId;
    }
    if (selectedSiteId !== "all" && sites.some((s) => s.id === selectedSiteId)) {
      return selectedSiteId;
    }
    return sites[0].id;
  }, [sites, pickedSiteId, selectedSiteId]);

  const activeSite = useMemo(
    () => sites.find((s) => s.id === effectiveSiteId) ?? null,
    [sites, effectiveSiteId]
  );

  const siteDetails = useMemo(() => {
    if (!activeSite) return null;
    const siteDevices = devices.filter((d) => d.siteId === activeSite.id);
    const siteSubnets = subnets.filter((s) => s.siteId === activeSite.id);
    const subnetIds = new Set(siteSubnets.map((s) => s.id));
    const deviceIds = new Set(siteDevices.map((d) => d.id));
    const usedIps = ipAddresses.filter(
      (ip) => subnetIds.has(ip.subnetId) && ip.status === "used"
    ).length;
    const totalIpCapacity = siteSubnets.reduce(
      (acc, sub) => acc + (parseCidr(sub.cidr)?.totalUsable ?? 254),
      0
    );
    const siteCredentialsCount = credentials.filter((c) =>
      deviceIds.has(c.deviceId)
    ).length;
    const siteTopologies = topologies.filter(
      (t) => t.siteId === activeSite.id || t.siteId === null
    );
    const onlineCount = siteDevices.filter((d) => d.status === "up").length;

    return {
      siteDevices,
      siteSubnets,
      usedIps,
      totalIpCapacity,
      siteCredentialsCount,
      siteTopologies,
      onlineCount,
    };
  }, [activeSite, devices, subnets, ipAddresses, credentials, topologies]);

  const openCreateModal = () => {
    setEditingSite(null);
    setFormName("");
    setFormCode("");
    setFormAddress("");
    setFormDescription("");
    setFormProvider("");
    setFormBandwidthMbps("");
    setFormBandwidthType("Dedicated");
    setFormGatewayIp("");
    setFormGatewayStatus("unknown");
    setFormLatencyMs(null);
    setFormPublicIp("");
    setPingError(null);
    setFormError(null);
    setFormModalOpen(true);
  };

  const openEditModal = (site: Site) => {
    setEditingSite(site);
    setFormName(site.name);
    setFormCode(site.code);
    setFormAddress(site.address ?? "");
    setFormDescription(site.description ?? "");
    setFormProvider(site.networkProvider ?? site.uplinkLabel ?? "");
    setFormBandwidthMbps(
      site.bandwidthMbps !== undefined ? String(site.bandwidthMbps) : ""
    );
    setFormBandwidthType(site.bandwidthType ?? "Dedicated");
    setFormGatewayIp(site.gatewayIp ?? "");
    setFormGatewayStatus(site.gatewayStatus ?? "unknown");
    setFormLatencyMs(site.latencyMs ?? null);
    setFormPublicIp(site.publicIp ?? "");
    setPingError(null);
    setFormError(null);
    setFormModalOpen(true);
  };

  const handleModalPing = async () => {
    setPingError(null);
    if (!formGatewayIp.trim()) {
      setPingError("Enter a gateway IP first.");
      return;
    }
    setPingingModal(true);
    const res = await pingSiteGateway(formGatewayIp.trim());
    setPingingModal(false);
    if (!res.ok && res.error) {
      setPingError(res.error);
    }
    setFormGatewayStatus(res.status);
    setFormLatencyMs(res.latencyMs);
  };

  const handleDetailPing = async (site: Site) => {
    if (!site.gatewayIp) return;
    setPingingDetailId(site.id);
    await pingSiteGateway(site.gatewayIp, site.id);
    setPingingDetailId(null);
  };

  const PUBLIC_IP_CIDR_REGEX =
    /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:3[0-2]|[12]?\d)$/;

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedPublicIp = formPublicIp.trim();
    if (trimmedPublicIp && !PUBLIC_IP_CIDR_REGEX.test(trimmedPublicIp)) {
      setFormError(
        "Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29)."
      );
      return;
    }

    const payload: Omit<Site, "id"> = {
      name: formName.trim(),
      code: formCode.trim().toUpperCase(),
      address: formAddress.trim() || undefined,
      description: formDescription.trim() || undefined,
      networkProvider: formProvider.trim() || undefined,
      bandwidthMbps: formBandwidthMbps ? Number(formBandwidthMbps) : undefined,
      bandwidthType: formBandwidthType,
      gatewayIp: formGatewayIp.trim() || undefined,
      gatewayStatus: formGatewayStatus,
      publicIp: trimmedPublicIp || undefined,
      uplinkLabel: formProvider.trim() || "Direct Uplink",
      uplinkStatus:
        formGatewayStatus === "online"
          ? "online"
          : formGatewayStatus === "timeout"
            ? "offline"
            : "online",
      latencyMs: formLatencyMs ?? undefined,
    };

    if (editingSite) {
      const res = await updateSite(editingSite.id, payload);
      if (!res.ok) {
        setFormError(res.error ?? "Failed to update site.");
        return;
      }
      setFormModalOpen(false);
    } else {
      const res = await addSite(payload);
      if (!res.ok) {
        setFormError(res.error ?? "Failed to add site.");
        return;
      }
      if (res.site) {
        setPickedSiteId(res.site.id);
      }
      setFormModalOpen(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSite) return;
    await deleteSite(deletingSite.id);
    setDeletingSite(null);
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
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          Sites
        </h1>

        {canEdit && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Add Site
          </button>
        )}
      </div>

      {/* Master-Detail */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Site List */}
        <div className="space-y-3 lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search site, provider, IP..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            {filteredSites.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
                <Building2 className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  No sites found
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredSites.map((site) => {
                  const sDevs = devices.filter((d) => d.siteId === site.id);
                  const sUp = sDevs.filter((d) => d.status === "up").length;
                  const sSubs = subnets.filter((s) => s.siteId === site.id);
                  const isActive = site.id === effectiveSiteId;
                  const gwDot =
                    site.gatewayStatus === "online"
                      ? "bg-emerald-500"
                      : site.gatewayStatus === "timeout"
                        ? "bg-red-500"
                        : "bg-slate-400";

                  return (
                    <div
                      key={site.id}
                      onClick={() => setPickedSiteId(site.id)}
                      className={`group cursor-pointer rounded-xl border p-3.5 transition ${
                        isActive
                          ? "border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500/20 dark:border-indigo-500/70 dark:bg-indigo-500/10"
                          : "border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800/30 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${gwDot}`}
                            />
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {site.name}
                            </p>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 shadow-2xs dark:bg-slate-900 dark:text-slate-300">
                              {site.code}
                            </span>
                            {site.networkProvider && (
                              <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {site.networkProvider}
                              </span>
                            )}
                          </div>
                        </div>

                        {canEdit && (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => openEditModal(site)}
                              title="Edit site"
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => setDeletingSite(site)}
                                title="Delete site"
                                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          <strong className="font-mono text-slate-700 dark:text-slate-200">
                            {sUp}/{sDevs.length}
                          </strong>{" "}
                          Online
                        </span>
                        <span>
                          {site.bandwidthMbps ? (
                            <strong className="font-mono text-slate-700 dark:text-slate-200">
                              {site.bandwidthMbps} Mbps
                            </strong>
                          ) : (
                            <>
                              <strong className="font-mono text-slate-700 dark:text-slate-200">
                                {sSubs.length}
                              </strong>{" "}
                              Subnets
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Site Detail */}
        <div className="space-y-5 lg:col-span-8">
          {!activeSite || !siteDetails ? (
            <div className="flex h-80 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <Building2 className="h-10 w-10 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                No site selected
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                      <Building2 className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                          {activeSite.name}
                        </h2>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {activeSite.code}
                        </span>
                        <GatewayStatusPill
                          status={activeSite.gatewayStatus}
                          latencyMs={activeSite.latencyMs}
                        />
                      </div>

                      {activeSite.address && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          {activeSite.address}
                        </p>
                      )}
                      {activeSite.description && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {activeSite.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSiteId(
                          selectedSiteId === activeSite.id
                            ? "all"
                            : activeSite.id
                        )
                      }
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                        selectedSiteId === activeSite.id
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      }`}
                    >
                      {selectedSiteId === activeSite.id ? "Active" : "Focus"}
                    </button>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(activeSite)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setDeletingSite(activeSite)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50/50 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Network Provider, Bandwidth, Gateway + Realtime Ping, Public IP */}
                <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex items-start gap-2.5">
                    <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <p className="text-[11px] text-slate-400">
                        Network Provider
                      </p>
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        {activeSite.networkProvider || "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <p className="text-[11px] text-slate-400">Bandwidth</p>
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {activeSite.bandwidthMbps
                          ? `${activeSite.bandwidthMbps} Mbps`
                          : "—"}
                        {activeSite.bandwidthType && (
                          <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                            {activeSite.bandwidthType}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Radio className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <div>
                        <p className="text-[11px] text-slate-400">
                          Gateway (ICMP)
                        </p>
                        <p className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                          {activeSite.gatewayIp || "—"}
                        </p>
                      </div>
                    </div>
                    {activeSite.gatewayIp && canEdit && (
                      <button
                        type="button"
                        disabled={pingingDetailId === activeSite.id}
                        onClick={() => void handleDetailPing(activeSite)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-60 dark:border-indigo-500/30 dark:bg-slate-900 dark:text-indigo-300"
                      >
                        {pingingDetailId === activeSite.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Activity className="h-3 w-3" />
                        )}
                        Check Ping
                      </button>
                    )}
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Globe className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <p className="text-[11px] text-slate-400">Public IP</p>
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {activeSite.publicIp || "—"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4 Mini Stats */}
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] text-slate-500">Online</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {siteDetails.onlineCount}
                      </span>
                      <span className="text-xs font-normal text-slate-400">
                        /{siteDetails.siteDevices.length}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] text-slate-500">Subnets</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                      {siteDetails.siteSubnets.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] text-slate-500">IPs Used</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                      {siteDetails.usedIps}
                      <span className="text-xs font-normal text-slate-400">
                        /{siteDetails.totalIpCapacity}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] text-slate-500">Credentials</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                      {siteDetails.siteCredentialsCount}
                    </p>
                  </div>
                </div>
              </div>

              {/* Devices in Site */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Devices ({siteDetails.siteDevices.length})
                    </h3>
                  </div>
                  <Link
                    href="/devices"
                    onClick={() => setSelectedSiteId(activeSite.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Manage
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                {siteDetails.siteDevices.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    No devices in this site.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {siteDetails.siteDevices.map((dev) => (
                      <div
                        key={dev.id}
                        onClick={() => openDeviceDrawer(dev.id, "overview")}
                        className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3 text-xs transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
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
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {dev.name}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {DEVICE_TYPE_LABELS[dev.type]}
                              {dev.vendor ? ` • ${dev.vendor}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="hidden font-mono font-medium text-slate-700 sm:inline dark:text-slate-300">
                            {dev.primaryIp}
                          </span>
                          <DeviceStatusBadge status={dev.status} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDeviceDrawer(dev.id, "credentials");
                            }}
                            title="View credentials"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Subnets & Topologies */}
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Grid3x3 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Subnets ({siteDetails.siteSubnets.length})
                      </h3>
                    </div>
                    <Link
                      href="/ipam"
                      onClick={() => setSelectedSiteId(activeSite.id)}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open IPAM
                    </Link>
                  </div>

                  {siteDetails.siteSubnets.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                      No subnets in this site.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {siteDetails.siteSubnets.map((sub) => {
                        const used = ipAddresses.filter(
                          (ip) => ip.subnetId === sub.id && ip.status === "used"
                        ).length;
                        const cap = parseCidr(sub.cidr)?.totalUsable ?? 254;
                        return (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-slate-800 dark:text-slate-100">
                                {sub.name}
                              </p>
                              <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                                {sub.cidr}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                              <span>GW: {sub.gateway || "—"}</span>
                              <span className="font-mono">
                                {used}/{cap} used
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Network className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Topologies ({siteDetails.siteTopologies.length})
                      </h3>
                    </div>
                    <Link
                      href="/topology"
                      onClick={() => setSelectedSiteId(activeSite.id)}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open Canvas
                    </Link>
                  </div>

                  {siteDetails.siteTopologies.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                      No topologies linked.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {siteDetails.siteTopologies.map((topo) => (
                        <Link
                          key={topo.id}
                          href="/topology"
                          onClick={() => setSelectedSiteId(activeSite.id)}
                          className="block rounded-xl border border-slate-200 px-3 py-2.5 text-xs transition hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-800 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10"
                        >
                          <p className="font-semibold text-slate-800 dark:text-slate-100">
                            {topo.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {topo.nodes.length} nodes • {topo.edges.length} links
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Site Modal */}
      {formModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSubmitForm}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {editingSite ? "Edit Site" : "Add Site"}
              </h2>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {formError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Site Name
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Site A (HQ)"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Site Code
                </label>
                <input
                  type="text"
                  required
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                  placeholder="SITE-A"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs uppercase focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Address
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="Street, City"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Optional site notes..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {/* Network Provider Name */}
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Network Provider Name
                </label>
                <input
                  type="text"
                  value={formProvider}
                  onChange={(e) => setFormProvider(e.target.value)}
                  placeholder="e.g. Telkom Astinet, Biznet, Icon+"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {/* Bandwidth (Mbps) + Type */}
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Bandwidth
                </label>
                <div className="relative mt-1">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formBandwidthMbps}
                    onChange={(e) => setFormBandwidthMbps(e.target.value)}
                    placeholder="100"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-14 pl-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-[11px] font-semibold text-slate-400">
                    Mbps
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Bandwidth Type
                </label>
                <select
                  value={formBandwidthType}
                  onChange={(e) =>
                    setFormBandwidthType(e.target.value as BandwidthType)
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {BANDWIDTH_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </div>

              {/* Gateway + Realtime ICMP Ping Check */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Gateway
                  </label>
                  <GatewayStatusPill
                    status={formGatewayStatus}
                    latencyMs={formLatencyMs}
                  />
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={formGatewayIp}
                    onChange={(e) => {
                      setFormGatewayIp(e.target.value);
                      setFormGatewayStatus("unknown");
                      setFormLatencyMs(null);
                      setPingError(null);
                    }}
                    placeholder="e.g. 103.41.204.1 or 8.8.8.8"
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <span className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    ICMP
                  </span>
                  <button
                    type="button"
                    disabled={pingingModal || !formGatewayIp.trim()}
                    onClick={() => void handleModalPing()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {pingingModal ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Pinging...
                      </>
                    ) : (
                      <>
                        <Activity className="h-3.5 w-3.5" />
                        Check Ping
                      </>
                    )}
                  </button>
                </div>
                {pingError && (
                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {pingError}
                  </p>
                )}
              </div>

              {/* Public IP (CIDR 0.0.0.0/0) */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Public IP
                  </label>
                  <span className="font-mono text-[10px] text-slate-400">
                    0.0.0.0/0
                  </span>
                </div>
                <input
                  type="text"
                  value={formPublicIp}
                  onChange={(e) => {
                    setFormPublicIp(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="0.0.0.0/0"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {editingSite ? "Save Changes" : "Add Site"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      {deletingSite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-2xl dark:border-red-500/30 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Delete {deletingSite.name}?
                </h2>
                <ul className="mt-2.5 space-y-1 rounded-xl bg-red-50/70 px-3 py-2 text-xs text-red-800 dark:bg-red-500/10 dark:text-red-300">
                  <li>
                    •{" "}
                    <strong>
                      {devices.filter((d) => d.siteId === deletingSite.id).length}
                    </strong>{" "}
                    devices & credentials
                  </li>
                  <li>
                    •{" "}
                    <strong>
                      {subnets.filter((s) => s.siteId === deletingSite.id).length}
                    </strong>{" "}
                    subnets & IP allocations
                  </li>
                  <li>
                    •{" "}
                    <strong>
                      {
                        topologies.filter((t) => t.siteId === deletingSite.id)
                          .length
                      }
                    </strong>{" "}
                    site topologies
                  </li>
                </ul>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSite(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Delete Site
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SitesPage() {
  return (
    <Suspense
      fallback={
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      }
    >
      <SitesPageContent />
    </Suspense>
  );
}
