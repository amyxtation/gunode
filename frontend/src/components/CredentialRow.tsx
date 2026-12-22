"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import type { Credential } from "@/types/network";

interface CredentialRowProps {
  credential: Credential;
  deviceLabel?: string;
  showDeviceLink?: boolean;
}

export function CredentialRow({
  credential,
  deviceLabel,
  showDeviceLink = false,
}: CredentialRowProps) {
  const {
    canRevealPassword,
    canEdit,
    revealCredential,
    copyCredential,
    deleteCredential,
    openDeviceDrawer,
  } = useGunode();

  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!revealedSecret) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRevealedSecret(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [revealedSecret]);

  const handleConfirmReveal = async () => {
    setRevealing(true);
    const res = await revealCredential(credential.id);
    setRevealing(false);
    if (res.ok && res.secret) {
      setSecondsLeft(30);
      setRevealedSecret(res.secret);
    }
    setConfirmReveal(false);
  };

  const handleCopy = async () => {
    const ok = await copyCredential(credential.id);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              <KeyRound className="h-3 w-3" />
              {credential.accessType}
            </span>
            {credential.port && (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                :{credential.port}
              </span>
            )}
            {showDeviceLink && deviceLabel && (
              <button
                type="button"
                onClick={() => openDeviceDrawer(credential.deviceId, "credentials")}
                className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-indigo-600 hover:underline dark:text-slate-300 dark:hover:text-indigo-400"
              >
                {deviceLabel}
              </button>
            )}
          </div>

          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Username
              </span>
              <p className="font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                {credential.username}
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Password
                </span>
                {revealedSecret && secondsLeft > 0 && (
                  <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                    Auto-hide {secondsLeft}s
                  </span>
                )}
              </div>
              <p className="font-mono text-xs font-semibold tracking-wide text-slate-900 dark:text-slate-100">
                {revealedSecret ?? "••••••••••••"}
              </p>
            </div>
          </div>

          {credential.notes && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {credential.notes}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canRevealPassword}
            onClick={() => void handleCopy()}
            title={
              canRevealPassword
                ? "Copy password (logged)"
                : "Viewer role cannot copy passwords"
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>

          {revealedSecret ? (
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 transition hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>Hide</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canRevealPassword}
              onClick={() => setConfirmReveal((prev) => !prev)}
              title={
                canRevealPassword
                  ? "Reveal password (logged)"
                  : "Viewer role cannot reveal passwords"
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            >
              {canRevealPassword ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span>Reveal</span>
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => void deleteCredential(credential.id)}
              title="Delete credential"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {confirmReveal && !revealedSecret && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>Reveal password? Recorded in Audit Log.</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmReveal(false)}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={revealing}
              onClick={() => void handleConfirmReveal()}
              className="rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {revealing ? "Revealing..." : "Confirm"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
