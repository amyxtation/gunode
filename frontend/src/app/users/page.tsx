"use client";

import React from "react";
import { RotateCcw } from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { InfoTooltip } from "@/components/InfoTooltip";
import { UserManagementPanel } from "@/components/UserManagementPanel";

export default function UsersPage() {
  const { hydrated, dataMode, refreshFromApi } = useGunode();

  if (!hydrated) {
    return (
      <div className="h-96 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            User Management
          </h1>
          <InfoTooltip text="Manage login accounts and RBAC roles (Admin, Operator, Viewer)." />
        </div>

        {dataMode === "api" && (
          <button
            type="button"
            onClick={() => void refreshFromApi()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Refresh
          </button>
        )}
      </div>

      <UserManagementPanel showStats />
    </div>
  );
}
