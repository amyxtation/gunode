"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { apiRequest } from "@/lib/api";
import { DEVICE_TYPE_LABELS } from "@/components/DeviceVisuals";
import type { DeviceType } from "@/types/network";

interface RemotePollerDevice {
  remote_id: number;
  name: string;
  hostname: string;
  primary_ip: string | null;
  os: string;
  vendor: string | null;
  model: string | null;
  type: DeviceType;
  location: string | null;
  status: "up" | "down";
  already_linked: boolean;
  linked_device_id: number | null;
  linked_device_name: string | null;
}

export function ImportRemoteDevicesModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { sites, selectedSiteId, refreshFromApi, pushToast } = useGunode();

  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remoteDevices, setRemoteDevices] = useState<RemotePollerDevice[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [targetSiteId, setTargetSiteId] = useState<string>("");

  const effectiveSiteId = useMemo(() => {
    if (targetSiteId && sites.some((s) => s.id === targetSiteId)) {
      return targetSiteId;
    }
    if (
      selectedSiteId !== "all" &&
      sites.some((s) => s.id === selectedSiteId)
    ) {
      return selectedSiteId;
    }
    return sites[0]?.id ?? "";
  }, [targetSiteId, selectedSiteId, sites]);

  const loadRemoteDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        devices: RemotePollerDevice[];
        message: string;
      }>("/monitoring/remote-devices");
      setRemoteDevices(res.devices ?? []);
      // Auto-select all unlinked (new) devices for one-click import
      const unlinkedIds = (res.devices ?? [])
        .filter((d) => !d.already_linked)
        .map((d) => d.remote_id);
      setSelectedIds(unlinkedIds);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load devices from monitoring poller."
      );
      setRemoteDevices([]);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadRemoteDevices();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, loadRemoteDevices]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return remoteDevices;
    return remoteDevices.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.primary_ip ?? "").toLowerCase().includes(q) ||
        d.hostname.toLowerCase().includes(q) ||
        d.os.toLowerCase().includes(q) ||
        (d.model ?? "").toLowerCase().includes(q)
    );
  }, [remoteDevices, search]);

  const unlinkedVisible = useMemo(
    () => filteredDevices.filter((d) => !d.already_linked),
    [filteredDevices]
  );

  const allUnlinkedSelected =
    unlinkedVisible.length > 0 &&
    unlinkedVisible.every((d) => selectedIds.includes(d.remote_id));

  const toggleSelectAll = () => {
    if (allUnlinkedSelected) {
      const visibleSet = new Set(unlinkedVisible.map((d) => d.remote_id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([
        ...selectedIds,
        ...unlinkedVisible.map((d) => d.remote_id),
      ]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleOne = (remoteId: number) => {
    setSelectedIds((prev) =>
      prev.includes(remoteId)
        ? prev.filter((id) => id !== remoteId)
        : [...prev, remoteId]
    );
  };

  const handleImport = async () => {
    if (!effectiveSiteId || selectedIds.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        imported: number;
        linked: number;
        skipped: number;
        message: string;
      }>("/monitoring/import", {
        method: "POST",
        body: {
          site_id: Number(effectiveSiteId),
          remote_device_ids: selectedIds,
        },
      });
      await refreshFromApi();
      pushToast({
        title: "Devices imported",
        description: res.message,
        variant: "success",
      });
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to import devices.";
      setError(msg);
      pushToast({
        title: "Import failed",
        description: msg,
        variant: "error",
      });
    } finally {
      setImporting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Import Devices from Poller
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {remoteDevices.length} discovered •{" "}
              {remoteDevices.filter((d) => !d.already_linked).length} new
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadRemoteDevices()}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Reload
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/30">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Target Site
            </label>
            {sites.length === 0 ? (
              <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                Create a Site first
              </span>
            ) : (
              <select
                value={effectiveSiteId}
                onChange={(e) => setTargetSiteId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter name, IP, OS..."
              className="w-52 rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              Fetching devices from poller...
            </div>
          ) : filteredDevices.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              No remote devices found.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/80">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={allUnlinkedSelected}
                      disabled={unlinkedVisible.length === 0}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                  <th className="px-3 py-2.5">Device</th>
                  <th className="px-3 py-2.5">IP</th>
                  <th className="px-3 py-2.5">Type / OS</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Gunode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredDevices.map((d) => {
                  const checked = selectedIds.includes(d.remote_id);
                  return (
                    <tr
                      key={d.remote_id}
                      onClick={() => {
                        if (!d.already_linked) toggleOne(d.remote_id);
                      }}
                      className={`transition ${
                        d.already_linked
                          ? "bg-slate-50/50 opacity-70 dark:bg-slate-800/20"
                          : "cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-indigo-500/10"
                      }`}
                    >
                      <td
                        className="px-4 py-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={d.already_linked}
                          onChange={() => toggleOne(d.remote_id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {d.name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">
                          ID #{d.remote_id}
                          {d.model ? ` • ${d.model}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {d.primary_ip ?? "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {DEVICE_TYPE_LABELS[d.type]}
                        </span>
                        {d.os && (
                          <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                            {d.os}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            d.status === "up"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                              : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              d.status === "up"
                                ? "bg-emerald-500"
                                : "bg-red-500"
                            }`}
                          />
                          {d.status === "up" ? "Up" : "Down"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {d.already_linked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            Linked
                          </span>
                        ) : (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                            New
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <span className="text-xs text-slate-500">
            <strong>{selectedIds.length}</strong> selected to import
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                importing || selectedIds.length === 0 || !effectiveSiteId
              }
              onClick={() => void handleImport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing...
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Import Selected ({selectedIds.length})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
