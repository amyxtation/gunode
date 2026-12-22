"use client";

import React, { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Trash2 } from "lucide-react";
import {
  DEVICE_TYPE_LABELS,
  DeviceTypeIcon,
} from "@/components/DeviceVisuals";
import type { DeviceStatus, DeviceType } from "@/types/network";

export interface DeviceNodeData extends Record<string, unknown> {
  deviceId: string;
  name: string;
  type: DeviceType;
  primaryIp: string;
  siteCode: string;
  status: DeviceStatus;
  editMode: boolean;
  onRemove?: (nodeId: string) => void;
}

export type GunodeDeviceNode = Node<DeviceNodeData, "deviceNode">;

/**
 * 10 evenly-spaced bidirectional connection ports around each device card
 * (used with ReactFlow ConnectionMode.Loose so any port connects to any port).
 */
export const DEVICE_NODE_HANDLES: Array<{
  id: string;
  position: Position;
  style: React.CSSProperties;
}> = [
  // Top (3 ports)
  { id: "top-1", position: Position.Top, style: { left: "24%" } },
  { id: "top-2", position: Position.Top, style: { left: "50%" } },
  { id: "top-3", position: Position.Top, style: { left: "76%" } },
  // Bottom (3 ports)
  { id: "bottom-1", position: Position.Bottom, style: { left: "24%" } },
  { id: "bottom-2", position: Position.Bottom, style: { left: "50%" } },
  { id: "bottom-3", position: Position.Bottom, style: { left: "76%" } },
  // Left (2 ports)
  { id: "left-1", position: Position.Left, style: { top: "32%" } },
  { id: "left-2", position: Position.Left, style: { top: "68%" } },
  // Right (2 ports)
  { id: "right-1", position: Position.Right, style: { top: "32%" } },
  { id: "right-2", position: Position.Right, style: { top: "68%" } },
];

export const VALID_HANDLE_IDS = new Set(DEVICE_NODE_HANDLES.map((h) => h.id));

export function normalizeHandleId(
  handleId: string | null | undefined,
  fallback: "source" | "target"
): string {
  if (handleId && VALID_HANDLE_IDS.has(handleId)) {
    return handleId;
  }
  if (handleId === "left") return "left-1";
  if (handleId === "right") return "right-1";
  if (handleId === "top") return "top-2";
  if (handleId === "bottom") return "bottom-2";
  return fallback === "source" ? "bottom-2" : "top-2";
}

function DeviceNodeComponent({
  id,
  data,
  selected,
}: NodeProps<GunodeDeviceNode>) {
  const isDown = data.status === "down";

  return (
    <div
      className={`group relative w-52 rounded-xl border bg-white px-3.5 py-3 shadow-sm transition-all dark:bg-slate-900 ${
        isDown
          ? "border-red-400 ring-2 ring-red-500/20 dark:border-red-500/80"
          : selected
            ? "border-indigo-500 ring-2 ring-indigo-500/20"
            : "border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500/60"
      }`}
    >
      {/* 10 evenly-spaced connection handles (3 top, 3 bottom, 2 left, 2 right) */}
      {DEVICE_NODE_HANDLES.map((h) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={h.position}
          style={h.style}
          isConnectable={data.editMode}
          className={`!h-2.5 !w-2.5 !border-2 !border-white transition-transform dark:!border-slate-900 ${
            data.editMode
              ? "!cursor-crosshair !bg-indigo-500 !opacity-100 hover:!scale-125 hover:!bg-indigo-600"
              : "!pointer-events-none !bg-slate-300 !opacity-0"
          }`}
        />
      ))}

      {data.editMode && data.onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onRemove?.(id);
          }}
          title="Remove node from canvas"
          className="absolute -top-2 -right-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-red-200 bg-white text-red-500 shadow-sm transition hover:bg-red-500 hover:text-white dark:border-red-500/40 dark:bg-slate-900"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      )}

      <div className="flex items-start gap-2.5">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            isDown
              ? "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400"
              : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400"
          }`}
        >
          <DeviceTypeIcon type={data.type} className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
              {data.name}
            </p>
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                isDown
                  ? "bg-red-500 status-down-pulse"
                  : data.status === "up"
                    ? "bg-emerald-500"
                    : "bg-amber-500"
              }`}
              title={isDown ? "Offline (Down)" : "Online (Up)"}
            />
          </div>
          <p className="mt-0.5 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {data.primaryIp}
          </p>
          <div className="mt-1.5 flex items-center justify-between text-[10px]">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {DEVICE_TYPE_LABELS[data.type]}
            </span>
            <span className="font-mono font-semibold text-slate-400">
              {data.siteCode}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export const DeviceNode = memo(DeviceNodeComponent);
