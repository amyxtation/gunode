"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Edit3, KeyRound, Plus, Search, Server, X } from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { CredentialRow } from "@/components/CredentialRow";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
} from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import type {
  AccessType,
  Device,
  DeviceStatus,
  DeviceType,
  MonitorMode,
} from "@/types/network";

const DEVICE_TYPES: DeviceType[] = [
  "router",
  "switch",
  "server",
  "nas",
  "ap",
  "firewall",
];

const ACCESS_TYPES: AccessType[] = [
  "SSH",
  "Winbox",
  "WebGUI",
  "IPMI",
  "SMB/NAS",
  "SNMP",
];

export default function DevicesPage() {
  const {
    hydrated,
    sites,
    devices,
    credentials,
    selectedSiteId,
    canEdit,
    openDeviceDrawer,
    addDevice,
    updateDevice,
    addCredential,
  } = useGunode();

  const [activeTab, setActiveTab] = useState<"inventory" | "vault">("inventory");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | DeviceType>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | DeviceStatus>("all");

  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [devName, setDevName] = useState("");
  const [devSiteId, setDevSiteId] = useState(sites[0]?.id ?? "");
  const [devType, setDevType] = useState<DeviceType>("router");
  const [devVendor, setDevVendor] = useState("");
  const [devModel, setDevModel] = useState("");
  const [devSerial, setDevSerial] = useState("");
  const [devIp, setDevIp] = useState("");
  const [devMonitorMode, setDevMonitorMode] =
    useState<MonitorMode>("icmp_snmp");
  const [devSnmpCommunity, setDevSnmpCommunity] = useState("");
  const [devClearSnmp, setDevClearSnmp] = useState(false);
  const [devSnmpPort, setDevSnmpPort] = useState("161");
  const [devTcpPort, setDevTcpPort] = useState("22");
  const [devStatus, setDevStatus] = useState<DeviceStatus>("unknown");
  const [devNotes, setDevNotes] = useState("");

  const [showAddCred, setShowAddCred] = useState(false);
  const [credDeviceId, setCredDeviceId] = useState(devices[0]?.id ?? "");
  const [credAccessType, setCredAccessType] = useState<AccessType>("SSH");
  const [credPort, setCredPort] = useState("22");
  const [credUsername, setCredUsername] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [credNotes, setCredNotes] = useState("");

  useEffect(() => {
    if (!showDeviceModal && !showAddCred) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showDeviceModal) {
        setShowDeviceModal(false);
        setEditingDevice(null);
      } else if (showAddCred) {
        setShowAddCred(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDeviceModal, showAddCred]);

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const deviceMap = useMemo(
    () => new Map(devices.map((d) => [d.id, d])),
    [devices]
  );

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (selectedSiteId !== "all" && d.siteId !== selectedSiteId) return false;
      if (typeFilter !== "all" && d.type !== typeFilter) return false;
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.primaryIp.toLowerCase().includes(q) ||
        (d.vendor ?? "").toLowerCase().includes(q) ||
        (d.model ?? "").toLowerCase().includes(q)
      );
    });
  }, [devices, selectedSiteId, typeFilter, statusFilter, search]);

  const filteredCredentials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return credentials.filter((c) => {
      const dev = deviceMap.get(c.deviceId);
      if (!dev) return false;
      if (selectedSiteId !== "all" && dev.siteId !== selectedSiteId)
        return false;
      if (!q) return true;
      return (
        dev.name.toLowerCase().includes(q) ||
        dev.primaryIp.toLowerCase().includes(q) ||
        c.accessType.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
      );
    });
  }, [credentials, deviceMap, selectedSiteId, search]);

  const openAddDeviceModal = () => {
    setEditingDevice(null);
    setDevName("");
    setDevSiteId(
      selectedSiteId !== "all" ? selectedSiteId : sites[0]?.id ?? ""
    );
    setDevType("router");
    setDevVendor("");
    setDevModel("");
    setDevSerial("");
    setDevIp("");
    setDevMonitorMode("icmp_snmp");
    setDevSnmpCommunity("");
    setDevClearSnmp(false);
    setDevSnmpPort("161");
    setDevTcpPort("22");
    setDevStatus("unknown");
    setDevNotes("");
    setShowDeviceModal(true);
  };

  const openEditDeviceModal = (dev: Device) => {
    setEditingDevice(dev);
    setDevName(dev.name);
    setDevSiteId(dev.siteId);
    setDevType(dev.type);
    setDevVendor(dev.vendor ?? "");
    setDevModel(dev.model ?? "");
    setDevSerial(dev.serialNumber ?? "");
    setDevIp(dev.primaryIp);
    setDevMonitorMode(dev.monitorMode ?? "icmp");
    setDevSnmpCommunity("");
    setDevClearSnmp(false);
    setDevSnmpPort(String(dev.snmpPort ?? 161));
    setDevTcpPort(String(dev.tcpPort ?? 22));
    setDevStatus(dev.status);
    setDevNotes(dev.notes ?? "");
    setShowDeviceModal(true);
  };

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devName.trim() || !devIp.trim()) return;

    if (editingDevice) {
      await updateDevice(editingDevice.id, {
        name: devName.trim(),
        siteId: devSiteId,
        type: devType,
        vendor: devVendor.trim(),
        model: devModel.trim(),
        serialNumber: devSerial.trim(),
        primaryIp: devIp.trim(),
        monitorMode: devMonitorMode,
        snmpCommunity:
          devMonitorMode === "icmp_snmp" && devSnmpCommunity.trim()
            ? devSnmpCommunity.trim()
            : undefined,
        clearSnmpCommunity: devMonitorMode === "icmp_snmp" && devClearSnmp,
        snmpPort: devSnmpPort ? Number(devSnmpPort) : 161,
        tcpPort:
          devMonitorMode === "tcp" && devTcpPort ? Number(devTcpPort) : null,
        status: devStatus,
        notes: devNotes.trim(),
      });
    } else {
      await addDevice({
        name: devName.trim(),
        siteId: devSiteId,
        type: devType,
        vendor: devVendor.trim() || undefined,
        model: devModel.trim() || undefined,
        serialNumber: devSerial.trim() || undefined,
        primaryIp: devIp.trim(),
        monitorMode: devMonitorMode,
        snmpCommunity:
          devMonitorMode === "icmp_snmp" && devSnmpCommunity.trim()
            ? devSnmpCommunity.trim()
            : undefined,
        snmpPort: devSnmpPort ? Number(devSnmpPort) : 161,
        tcpPort:
          devMonitorMode === "tcp" && devTcpPort ? Number(devTcpPort) : null,
        status: devStatus,
        notes: devNotes.trim() || undefined,
      });
    }

    setShowDeviceModal(false);
    setEditingDevice(null);
  };

  const handleCreateCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credDeviceId || !credUsername.trim() || !credPassword.trim()) return;
    await addCredential({
      deviceId: credDeviceId,
      accessType: credAccessType,
      port: credPort ? Number(credPort) : null,
      username: credUsername.trim(),
      secretValue: credPassword.trim(),
      notes: credNotes.trim() || undefined,
    });
    setCredUsername("");
    setCredPassword("");
    setCredNotes("");
    setShowAddCred(false);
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
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Devices & Vault
          </h1>
          <InfoTooltip text="Network inventory and AES-256 encrypted credential vault. Reveal & copy actions are logged." />
        </div>

        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={devices.length === 0}
              onClick={() => {
                setCredDeviceId(filteredDevices[0]?.id ?? devices[0]?.id ?? "");
                setShowAddCred(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Add Credential
            </button>
            <button
              type="button"
              disabled={sites.length === 0}
              title={sites.length === 0 ? "Create a site first" : "Add device"}
              onClick={openAddDeviceModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              Add Device
            </button>
          </div>
        )}
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab("inventory")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "inventory"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            Inventory ({filteredDevices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vault")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "vault"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Vault ({filteredCredentials.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, IP, vendor..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          {activeTab === "inventory" && (
            <>
              <select
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as "all" | DeviceType)
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Types</option>
                {DEVICE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DEVICE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "all" | DeviceStatus)
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Status</option>
                <option value="up">Online</option>
                <option value="down">Offline</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Content */}
      {activeTab === "inventory" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {filteredDevices.length === 0 ? (
            <div className="p-12 text-center">
              <Server className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                No devices found
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">Device</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Site</th>
                    <th className="px-4 py-3">Management IP</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Vault</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDevices.map((dev) => {
                    const site = siteMap.get(dev.siteId);
                    const credCount = credentials.filter(
                      (c) => c.deviceId === dev.id
                    ).length;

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
                              <p className="text-[11px] text-slate-400">
                                {[dev.vendor, dev.model]
                                  .filter(Boolean)
                                  .join(" ") || "—"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-600 dark:text-slate-300">
                          {DEVICE_TYPE_LABELS[dev.type]}
                        </td>
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {site?.name ?? "—"}
                        </td>
                        <td className="px-4 py-3.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {dev.primaryIp}
                        </td>
                        <td className="px-4 py-3.5">
                          <DeviceStatusBadge status={dev.status} />
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <KeyRound className="h-3 w-3 text-slate-400" />
                            {credCount}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditDeviceModal(dev);
                                }}
                                title="Edit device"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-indigo-400"
                              >
                                <Edit3 className="h-3 w-3" />
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDeviceDrawer(dev.id, "credentials");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-indigo-400"
                            >
                              <KeyRound className="h-3 w-3" />
                              Credentials
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : filteredCredentials.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <KeyRound className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
            No credentials found
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredCredentials.map((cred) => {
            const dev = deviceMap.get(cred.deviceId);
            return (
              <CredentialRow
                key={cred.id}
                credential={cred}
                deviceLabel={dev ? `${dev.name} (${dev.primaryIp})` : undefined}
                showDeviceLink
              />
            );
          })}
        </div>
      )}

      {/* Add / Edit Device Modal */}
      {showDeviceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSaveDevice}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {editingDevice ? "Edit Device" : "Add Device"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowDeviceModal(false);
                  setEditingDevice(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Device Name
                </label>
                <input
                  type="text"
                  required
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="Core-Router-HQ"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Site
                </label>
                <select
                  value={devSiteId}
                  onChange={(e) => setDevSiteId(e.target.value)}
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
                  Type
                </label>
                <select
                  value={devType}
                  onChange={(e) => setDevType(e.target.value as DeviceType)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {DEVICE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {DEVICE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Management IP
                </label>
                <input
                  type="text"
                  required
                  value={devIp}
                  onChange={(e) => setDevIp(e.target.value)}
                  placeholder="10.10.10.1"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Status
                </label>
                <select
                  value={devStatus}
                  onChange={(e) => setDevStatus(e.target.value as DeviceStatus)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="up">Online</option>
                  <option value="down">Offline</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Vendor
                </label>
                <input
                  type="text"
                  value={devVendor}
                  onChange={(e) => setDevVendor(e.target.value)}
                  placeholder="MikroTik / Cisco / Dell"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Model
                </label>
                <input
                  type="text"
                  value={devModel}
                  onChange={(e) => setDevModel(e.target.value)}
                  placeholder="CCR2116-12G-4S+"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Serial Number
                </label>
                <input
                  type="text"
                  value={devSerial}
                  onChange={(e) => setDevSerial(e.target.value)}
                  placeholder="SN-0019283"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Monitor Mode
                </label>
                <select
                  value={devMonitorMode}
                  onChange={(e) =>
                    setDevMonitorMode(e.target.value as MonitorMode)
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="icmp_snmp">ICMP + SNMPv2c</option>
                  <option value="icmp">ICMP Ping Only</option>
                  <option value="tcp">TCP Port Probe</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
              {devMonitorMode === "icmp_snmp" && (
                <>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      SNMPv2c Community{" "}
                      {editingDevice?.hasCustomSnmpCommunity
                        ? "(Custom set)"
                        : "(optional)"}
                    </label>
                    <input
                      type="password"
                      value={devSnmpCommunity}
                      onChange={(e) => {
                        setDevSnmpCommunity(e.target.value);
                        if (e.target.value) setDevClearSnmp(false);
                      }}
                      placeholder={
                        editingDevice
                          ? "Leave blank to keep current"
                          : "Leave blank for global default"
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    {editingDevice?.hasCustomSnmpCommunity && (
                      <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-500">
                        <input
                          type="checkbox"
                          checked={devClearSnmp}
                          onChange={(e) => setDevClearSnmp(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                        Use global default community
                      </label>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      SNMP Port
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="65535"
                      value={devSnmpPort}
                      onChange={(e) => setDevSnmpPort(e.target.value)}
                      placeholder="161"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </>
              )}
              {devMonitorMode === "tcp" && (
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    TCP Probe Port
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={devTcpPort}
                    onChange={(e) => setDevTcpPort(e.target.value)}
                    placeholder="22 / 443 / 8291"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={devNotes}
                  onChange={(e) => setDevNotes(e.target.value)}
                  placeholder="Optional notes..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeviceModal(false);
                  setEditingDevice(null);
                }}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {editingDevice ? "Save Changes" : "Save Device"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Credential Modal */}
      {showAddCred && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateCredential}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Add Credential
              </h2>
              <button
                type="button"
                onClick={() => setShowAddCred(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Device
                </label>
                <select
                  required
                  value={credDeviceId}
                  onChange={(e) => setCredDeviceId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.primaryIp})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Access Type
                  </label>
                  <select
                    value={credAccessType}
                    onChange={(e) => {
                      const val = e.target.value as AccessType;
                      setCredAccessType(val);
                      const ports: Record<AccessType, string> = {
                        SSH: "22",
                        Winbox: "8291",
                        WebGUI: "443",
                        IPMI: "443",
                        "SMB/NAS": "5001",
                        SNMP: "161",
                      };
                      setCredPort(ports[val]);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {ACCESS_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Port
                  </label>
                  <input
                    type="number"
                    value={credPort}
                    onChange={(e) => setCredPort(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    placeholder="netadmin"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Notes
                </label>
                <input
                  type="text"
                  value={credNotes}
                  onChange={(e) => setCredNotes(e.target.value)}
                  placeholder="Optional notes..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCred(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Save to Vault
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
