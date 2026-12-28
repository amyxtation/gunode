"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Edit3,
  ExternalLink,
  KeyRound,
  MapPin,
  Network,
  Plus,
  Save,
  ServerCog,
  Trash2,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { CredentialRow } from "@/components/CredentialRow";
import {
  DEVICE_TYPE_LABELS,
  DeviceStatusBadge,
  DeviceTypeIcon,
  IpStatusBadge,
  formatTimestamp,
} from "@/components/DeviceVisuals";
import { InfoTooltip } from "@/components/InfoTooltip";
import type { AccessType, DeviceType, MonitorMode } from "@/types/network";

const DEVICE_TYPES: DeviceType[] = [
  "router",
  "switch",
  "server",
  "nas",
  "ap",
  "firewall",
];

const MONITOR_MODE_LABELS: Record<MonitorMode, string> = {
  icmp_snmp: "ICMP + SNMPv2c",
  icmp: "ICMP Ping",
  tcp: "TCP Probe",
  disabled: "Disabled",
};

const ACCESS_TYPES: AccessType[] = [
  "SSH",
  "Winbox",
  "WebGUI",
  "IPMI",
  "SMB/NAS",
  "SNMP",
];

export function DeviceSlideOver() {
  const { slideOver, devices } = useGunode();
  if (!slideOver.deviceId) return null;
  const exists = devices.some((d) => d.id === slideOver.deviceId);
  if (!exists) return null;

  return (
    <DeviceSlideOverContent
      key={`${slideOver.deviceId}-${slideOver.initialTab}`}
      deviceId={slideOver.deviceId}
      initialTab={slideOver.initialTab}
    />
  );
}

function DeviceSlideOverContent({
  deviceId,
  initialTab,
}: {
  deviceId: string;
  initialTab: "overview" | "credentials";
}) {
  const {
    closeDeviceDrawer,
    devices,
    sites,
    credentials,
    ipAddresses,
    subnets,
    canEdit,
    isAdmin,
    updateDevice,
    deleteDevice,
    addCredential,
  } = useGunode();

  const [activeTab, setActiveTab] = useState<"overview" | "credentials">(
    initialTab
  );
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editSiteId, setEditSiteId] = useState("");
  const [editType, setEditType] = useState<DeviceType>("router");
  const [editIp, setEditIp] = useState("");
  const [editVendor, setEditVendor] = useState("");
  const [editModel, setEditModel] = useState("");
  const [editSerial, setEditSerial] = useState("");
  const [editMode, setEditMode] = useState<MonitorMode>("icmp");
  const [editSnmpPort, setEditSnmpPort] = useState("161");
  const [editTcpPort, setEditTcpPort] = useState("22");
  const [editNotes, setEditNotes] = useState("");

  const [showAddCred, setShowAddCred] = useState(false);
  const [accessType, setAccessType] = useState<AccessType>("SSH");
  const [port, setPort] = useState<string>("22");
  const [username, setUsername] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDeviceDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDeviceDrawer]);

  const device = devices.find((d) => d.id === deviceId);
  if (!device) return null;

  const site = sites.find((s) => s.id === device.siteId);
  const deviceCreds = credentials.filter((c) => c.deviceId === device.id);
  const deviceIps = ipAddresses.filter((ip) => ip.deviceId === device.id);

  const handleAddCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !secretValue.trim()) return;
    await addCredential({
      deviceId: device.id,
      accessType,
      port: port ? Number(port) : null,
      username: username.trim(),
      secretValue: secretValue.trim(),
      notes: notes.trim() || undefined,
    });
    setUsername("");
    setSecretValue("");
    setNotes("");
    setShowAddCred(false);
  };

  const startEditing = () => {
    setEditName(device.name);
    setEditSiteId(device.siteId);
    setEditType(device.type);
    setEditIp(device.primaryIp);
    setEditVendor(device.vendor ?? "");
    setEditModel(device.model ?? "");
    setEditSerial(device.serialNumber ?? "");
    setEditMode(device.monitorMode ?? "icmp");
    setEditSnmpPort(String(device.snmpPort ?? 161));
    setEditTcpPort(String(device.tcpPort ?? 22));
    setEditNotes(device.notes ?? "");
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim() || !editIp.trim()) return;
    await updateDevice(device.id, {
      name: editName.trim(),
      siteId: editSiteId,
      type: editType,
      primaryIp: editIp.trim(),
      vendor: editVendor.trim(),
      model: editModel.trim(),
      serialNumber: editSerial.trim(),
      monitorMode: editMode,
      snmpPort: editSnmpPort ? Number(editSnmpPort) : 161,
      tcpPort: editMode === "tcp" && editTcpPort ? Number(editTcpPort) : null,
      notes: editNotes.trim(),
    });
    setEditing(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px] transition-opacity"
        onClick={closeDeviceDrawer}
      />

      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <DeviceTypeIcon type={device.type} className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                  {device.name}
                </h2>
                <DeviceStatusBadge status={device.status} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                  {device.primaryIp}
                </span>
                <span>•</span>
                <span>{DEVICE_TYPE_LABELS[device.type]}</span>
                {site && (
                  <>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {site.name}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDeviceDrawer}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200 px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className={`relative flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              activeTab === "overview"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <ServerCog className="h-3.5 w-3.5" />
            Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("credentials")}
            className={`relative flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              activeTab === "credentials"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Credentials
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {deviceCreds.length}
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {activeTab === "overview" ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    Live Monitoring Status
                  </div>
                  {canEdit && !editing && (
                    <button
                      type="button"
                      onClick={startEditing}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit Device
                    </button>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-400">Monitor Mode</p>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      {MONITOR_MODE_LABELS[device.monitorMode ?? "icmp"]}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Uptime</p>
                    <p
                      className={`mt-0.5 font-mono font-semibold ${
                        device.status === "down"
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {device.uptimeText ?? "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Last Polled</p>
                    <p className="mt-0.5 font-medium text-slate-700 dark:text-slate-300">
                      {formatTimestamp(device.lastPolledAt)}
                    </p>
                  </div>
                </div>
              </div>

              {editing ? (
                <form
                  onSubmit={handleSaveEdit}
                  className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/35 p-4 dark:border-indigo-500/30 dark:bg-indigo-500/10"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                      Edit Device Info
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Device Name
                      </label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Site
                      </label>
                      <select
                        value={editSiteId}
                        onChange={(e) => setEditSiteId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        {sites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Type
                      </label>
                      <select
                        value={editType}
                        onChange={(e) =>
                          setEditType(e.target.value as DeviceType)
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        {DEVICE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {DEVICE_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Management IP
                      </label>
                      <input
                        type="text"
                        required
                        value={editIp}
                        onChange={(e) => setEditIp(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Monitor Mode
                      </label>
                      <select
                        value={editMode}
                        onChange={(e) =>
                          setEditMode(e.target.value as MonitorMode)
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="icmp_snmp">ICMP + SNMPv2c</option>
                        <option value="icmp">ICMP Ping Only</option>
                        <option value="tcp">TCP Port Probe</option>
                        <option value="disabled">Disabled</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Vendor
                      </label>
                      <input
                        type="text"
                        value={editVendor}
                        onChange={(e) => setEditVendor(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Model
                      </label>
                      <input
                        type="text"
                        value={editModel}
                        onChange={(e) => setEditModel(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Serial Number
                      </label>
                      <input
                        type="text"
                        value={editSerial}
                        onChange={(e) => setEditSerial(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    {editMode === "icmp_snmp" && (
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          SNMP Port
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="65535"
                          value={editSnmpPort}
                          onChange={(e) => setEditSnmpPort(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {editMode === "tcp" && (
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          TCP Port
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="65535"
                          value={editTcpPort}
                          onChange={(e) => setEditTcpPort(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Notes
                      </label>
                      <textarea
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Optional notes..."
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save Changes
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Specifications
                    </h3>
                    <dl className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/40">
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <dt className="text-slate-500">Management IP</dt>
                        <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {device.primaryIp}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <dt className="text-slate-500">Vendor & Model</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">
                          {[device.vendor, device.model]
                            .filter(Boolean)
                            .join(" ") || "—"}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <dt className="text-slate-500">Serial Number</dt>
                        <dd className="font-mono text-slate-700 dark:text-slate-300">
                          {device.serialNumber || "—"}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <dt className="text-slate-500">Site</dt>
                        <dd className="font-medium text-slate-800 dark:text-slate-200">
                          {site?.name ?? "—"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Assigned IPs ({deviceIps.length})
                  </h3>
                  <Link
                    href="/ipam"
                    onClick={closeDeviceDrawer}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Open IPAM
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
                {deviceIps.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-400 dark:border-slate-800">
                    No IPs linked in IPAM.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {deviceIps.map((ip) => {
                      const sub = subnets.find((s) => s.id === ip.subnetId);
                      return (
                        <div
                          key={ip.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                        >
                          <div>
                            <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {ip.ipAddress}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {sub?.name ?? ip.subnetId}
                            </p>
                          </div>
                          <IpStatusBadge status={ip.status} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {device.notes && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Notes
                  </h3>
                  <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                    {device.notes}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setActiveTab("credentials")}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <KeyRound className="h-4 w-4" />
                View Credentials ({deviceCreds.length})
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Access Vault
                  </h3>
                  <InfoTooltip text="Encrypted with AES-256. Reveal and copy actions are recorded in the Audit Log." />
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setShowAddCred((p) => !p)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                )}
              </div>

              {showAddCred && (
                <form
                  onSubmit={handleAddCredential}
                  className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10"
                >
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Access Type
                      </label>
                      <select
                        value={accessType}
                        onChange={(e) => {
                          const val = e.target.value as AccessType;
                          setAccessType(val);
                          const defaultPorts: Record<AccessType, string> = {
                            SSH: "22",
                            Winbox: "8291",
                            WebGUI: "443",
                            IPMI: "443",
                            "SMB/NAS": "5001",
                            SNMP: "161",
                          };
                          setPort(defaultPorts[val]);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        {ACCESS_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Port
                      </label>
                      <input
                        type="number"
                        value={port}
                        onChange={(e) => setPort(e.target.value)}
                        placeholder="22"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="admin"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        value={secretValue}
                        onChange={(e) => setSecretValue(e.target.value)}
                        placeholder="••••••••"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Notes (optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Management VLAN only"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddCred(false)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              {deviceCreds.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
                  <KeyRound className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                    No credentials stored
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {deviceCreds.map((cred) => (
                    <CredentialRow key={cred.id} credential={cred} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
          <Link
            href="/topology"
            onClick={closeDeviceDrawer}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 transition hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400"
          >
            <Network className="h-3.5 w-3.5" />
            View in Topology
          </Link>
          {isAdmin && (
            <button
              type="button"
              onClick={() => void deleteDevice(device.id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Device
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
