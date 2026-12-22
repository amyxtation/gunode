"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  reconnectEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
} from "@xyflow/react";
import {
  Edit3,
  Eye,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  DeviceNode,
  normalizeHandleId,
  type GunodeDeviceNode,
} from "@/components/topology/DeviceNode";
import {
  NetworkEdge,
  type GunodeNetworkEdge,
} from "@/components/topology/NetworkEdge";
import type { TopologyEdgeRecord, TopologyNodeRecord } from "@/types/network";

const nodeTypes = {
  deviceNode: DeviceNode,
};

const edgeTypes = {
  networkEdge: NetworkEdge,
};

type LinkType = NonNullable<TopologyEdgeRecord["linkType"]>;

function buildEdgeVisualStyle(linkType: LinkType, isLinkDown: boolean) {
  const stroke = isLinkDown
    ? "#ef4444"
    : linkType === "vpn"
      ? "#4f46e5"
      : linkType === "fiber"
        ? "#0284c7"
        : linkType === "wireless"
          ? "#d97706"
          : "#64748b";

  const strokeDasharray = isLinkDown
    ? "6 4"
    : linkType === "vpn"
      ? "8 4"
      : linkType === "wireless"
        ? "3 4"
        : undefined;

  return {
    animated: isLinkDown || linkType === "vpn",
    style: {
      stroke,
      strokeWidth: isLinkDown ? 2.6 : 2,
      strokeDasharray,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 14,
      height: 14,
      color: stroke,
    },
  };
}

function assignParallelMetadata(
  edgeList: GunodeNetworkEdge[]
): GunodeNetworkEdge[] {
  const groups = new Map<string, string[]>();
  for (const e of edgeList) {
    const key =
      e.source < e.target
        ? `${e.source}::${e.target}`
        : `${e.target}::${e.source}`;
    const list = groups.get(key) ?? [];
    list.push(e.id);
    groups.set(key, list);
  }

  return edgeList.map((e) => {
    const key =
      e.source < e.target
        ? `${e.source}::${e.target}`
        : `${e.target}::${e.source}`;
    const group = groups.get(key) ?? [e.id];
    const idx = group.indexOf(e.id);
    return {
      ...e,
      data: {
        ...e.data,
        parallelIndex: idx >= 0 ? idx : 0,
        parallelCount: group.length,
      },
    };
  });
}

function parseEndpointInterfaces(er: TopologyEdgeRecord): {
  sourceInterface: string;
  targetInterface: string;
} {
  if (er.sourceInterface !== undefined || er.targetInterface !== undefined) {
    return {
      sourceInterface: er.sourceInterface ?? "",
      targetInterface: er.targetInterface ?? "",
    };
  }
  if (er.label && /→|->/.test(er.label)) {
    const [src = "", tgt = ""] = er.label.split(/\s*(?:→|->)\s*/, 2);
    return { sourceInterface: src.trim(), targetInterface: tgt.trim() };
  }
  return { sourceInterface: er.label?.trim() ?? "", targetInterface: "" };
}

export default function TopologyPage() {
  const {
    hydrated,
    topologies,
    devices,
    sites,
    selectedSiteId,
    canEdit,
    openDeviceDrawer,
    createTopology,
    saveTopologyLayout,
    deleteTopology,
    pushToast,
  } = useGunode();

  const visibleTopologies = useMemo(() => {
    if (selectedSiteId === "all") return topologies;
    return topologies.filter(
      (t) => t.siteId === null || t.siteId === selectedSiteId
    );
  }, [topologies, selectedSiteId]);

  const [activeTopoId, setActiveTopoId] = useState<string>("");
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [sourceIfaceDraft, setSourceIfaceDraft] = useState("");
  const [targetIfaceDraft, setTargetIfaceDraft] = useState("");
  const [edgeLinkTypeDraft, setEdgeLinkTypeDraft] =
    useState<LinkType>("copper");

  const [newTopoName, setNewTopoName] = useState("");
  const [newTopoSite, setNewTopoSite] = useState<string>("all");
  const [newTopoDesc, setNewTopoDesc] = useState("");

  const nodeSeqRef = useRef(1);
  const edgeSeqRef = useRef(1);

  const effectiveTopoId = useMemo(() => {
    if (visibleTopologies.length === 0) return "";
    if (visibleTopologies.some((t) => t.id === activeTopoId)) {
      return activeTopoId;
    }
    return visibleTopologies[0].id;
  }, [visibleTopologies, activeTopoId]);

  const activeTopology = useMemo(
    () => visibleTopologies.find((t) => t.id === effectiveTopoId) ?? null,
    [visibleTopologies, effectiveTopoId]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<GunodeDeviceNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<GunodeNetworkEdge>([]);
  const edgesRef = useRef<GunodeNetworkEdge[]>([]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const openEdgeEditorById = useCallback(
    (edgeId: string) => {
      const found = edgesRef.current.find((e) => e.id === edgeId);
      if (!found) return;
      setSelectedEdgeId(found.id);
      setSourceIfaceDraft(found.data?.sourceInterface ?? "");
      setTargetIfaceDraft(found.data?.targetInterface ?? "");
      setEdgeLinkTypeDraft(found.data?.linkType ?? "copper");
      setEdges((eds) =>
        eds.map((e) => ({
          ...e,
          selected: e.id === edgeId,
          data: { ...e.data, isSelected: e.id === edgeId },
        }))
      );
    },
    [setEdges]
  );

  const clearSelectedEdge = useCallback(() => {
    setSelectedEdgeId(null);
    setEdges((eds) =>
      eds.map((e) => ({
        ...e,
        selected: false,
        data: { ...e.data, isSelected: false },
      }))
    );
  }, [setEdges]);

  const handleUpdateEdgeWaypoints = useCallback(
    (edgeId: string, waypoints: Array<{ x: number; y: number }> | undefined) => {
      setEdges((eds) =>
        eds.map((e) =>
          e.id === edgeId
            ? {
                ...e,
                data: {
                  ...e.data,
                  waypoints,
                },
              }
            : e
        )
      );
    },
    [setEdges]
  );

  const handleRemoveNode = useCallback(
    (nodeId: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) =>
        assignParallelMetadata(
          eds.filter((e) => e.source !== nodeId && e.target !== nodeId)
        )
      );
    },
    [setNodes, setEdges]
  );

  const hydrateCanvasFromTopology = useCallback(
    (forceEditMode?: boolean) => {
      const effectiveEdit = forceEditMode ?? editMode;
      if (!activeTopology) {
        setNodes([]);
        setEdges([]);
        return;
      }

      const deviceMap = new Map(devices.map((d) => [d.id, d]));
      const siteMap = new Map(sites.map((s) => [s.id, s]));

      const builtNodes: GunodeDeviceNode[] = [];
      for (const nr of activeTopology.nodes) {
        const dev = deviceMap.get(nr.deviceId);
        if (!dev) continue;
        const site = siteMap.get(dev.siteId);
        builtNodes.push({
          id: nr.id,
          type: "deviceNode",
          position: { x: nr.position.x, y: nr.position.y },
          data: {
            deviceId: dev.id,
            name: dev.name,
            type: dev.type,
            primaryIp: dev.primaryIp,
            siteCode: site?.code ?? "SITE",
            status: dev.status,
            editMode: effectiveEdit,
            onRemove: handleRemoveNode,
          },
        });
      }

      const nodeDeviceMap = new Map(
        builtNodes.map((n) => [n.id, deviceMap.get(n.data.deviceId)])
      );

      const builtEdges: GunodeNetworkEdge[] = activeTopology.edges.map((er) => {
        const srcDev = nodeDeviceMap.get(er.source);
        const tgtDev = nodeDeviceMap.get(er.target);
        const isLinkDown =
          srcDev?.status === "down" || tgtDev?.status === "down";
        const linkType: LinkType = er.linkType ?? "copper";
        const { sourceInterface, targetInterface } =
          parseEndpointInterfaces(er);
        const visual = buildEdgeVisualStyle(linkType, isLinkDown);

        return {
          id: er.id,
          type: "networkEdge",
          source: er.source,
          target: er.target,
          sourceHandle: normalizeHandleId(er.sourceHandle, "source"),
          targetHandle: normalizeHandleId(er.targetHandle, "target"),
          animated: visual.animated,
          style: visual.style,
          markerEnd: visual.markerEnd,
          data: {
            linkType,
            sourceInterface,
            targetInterface,
            sourceDeviceName: srcDev?.name,
            targetDeviceName: tgtDev?.name,
            waypoints: er.waypoints,
            isLinkDown,
            editMode: effectiveEdit,
            onSelectEdge: openEdgeEditorById,
            onUpdateWaypoints: handleUpdateEdgeWaypoints,
          },
        };
      });

      setNodes(builtNodes);
      setEdges(assignParallelMetadata(builtEdges));
    },
    [
      activeTopology,
      devices,
      sites,
      editMode,
      handleRemoveNode,
      openEdgeEditorById,
      handleUpdateEdgeWaypoints,
      setNodes,
      setEdges,
    ]
  );

  // Hydrate canvas from saved topology in View Mode (never overwrite unsaved Edit Mode changes)
  useEffect(() => {
    if (editMode) return;
    hydrateCanvasFromTopology(false);
  }, [editMode, hydrateCanvasFromTopology]);

  // Keep node live status/labels synced during Edit Mode without resetting positions or cables
  useEffect(() => {
    if (!editMode) return;
    const deviceMap = new Map(devices.map((d) => [d.id, d]));
    const siteMap = new Map(sites.map((s) => [s.id, s]));
    setNodes((nds) =>
      nds.map((n) => {
        const dev = deviceMap.get(n.data.deviceId);
        if (!dev) return n;
        const site = siteMap.get(dev.siteId);
        return {
          ...n,
          data: {
            ...n.data,
            name: dev.name,
            type: dev.type,
            primaryIp: dev.primaryIp,
            siteCode: site?.code ?? n.data.siteCode,
            status: dev.status,
            editMode: true,
            onRemove: handleRemoveNode,
          },
        };
      })
    );
  }, [editMode, devices, sites, handleRemoveNode, setNodes]);

  const enterEditMode = useCallback(() => {
    setNodes((nds) =>
      nds.map((n) => ({
        ...n,
        data: { ...n.data, editMode: true, onRemove: handleRemoveNode },
      }))
    );
    setEdges((eds) =>
      eds.map((e) => ({
        ...e,
        data: {
          ...e.data,
          editMode: true,
          onSelectEdge: openEdgeEditorById,
          onUpdateWaypoints: handleUpdateEdgeWaypoints,
        },
      }))
    );
    setEditMode(true);
  }, [
    handleRemoveNode,
    openEdgeEditorById,
    handleUpdateEdgeWaypoints,
    setNodes,
    setEdges,
  ]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!editMode) return;
      if (
        !connection.source ||
        !connection.target ||
        connection.source === connection.target
      ) {
        return;
      }

      const srcNode = nodes.find((n) => n.id === connection.source);
      const tgtNode = nodes.find((n) => n.id === connection.target);
      const isLinkDown =
        srcNode?.data.status === "down" || tgtNode?.data.status === "down";
      const linkType: LinkType = "copper";
      const visual = buildEdgeVisualStyle(linkType, isLinkDown);

      const seq = edgeSeqRef.current++;
      const newEdgeId = `e-${Date.now().toString(36)}-${seq}`;
      const newEdge: GunodeNetworkEdge = {
        id: newEdgeId,
        type: "networkEdge",
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? "bottom-2",
        targetHandle: connection.targetHandle ?? "top-2",
        animated: visual.animated,
        style: visual.style,
        markerEnd: visual.markerEnd,
        data: {
          linkType,
          sourceInterface: "eth0",
          targetInterface: "eth0",
          sourceDeviceName: srcNode?.data.name,
          targetDeviceName: tgtNode?.data.name,
          isLinkDown,
          editMode: true,
          onSelectEdge: openEdgeEditorById,
          onUpdateWaypoints: handleUpdateEdgeWaypoints,
        },
      };

      setEdges((eds) =>
        assignParallelMetadata([
          ...eds.map((e) => ({
            ...e,
            selected: false,
            data: { ...e.data, isSelected: false },
          })),
          {
            ...newEdge,
            selected: true,
            data: { ...newEdge.data, isSelected: true },
          },
        ])
      );
      setSelectedEdgeId(newEdgeId);
      setSourceIfaceDraft("eth0");
      setTargetIfaceDraft("eth0");
      setEdgeLinkTypeDraft(linkType);
    },
    [editMode, nodes, openEdgeEditorById, handleUpdateEdgeWaypoints, setEdges]
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      if (!editMode) return;
      if (
        !newConnection.source ||
        !newConnection.target ||
        newConnection.source === newConnection.target
      ) {
        return;
      }
      setEdges((eds) =>
        assignParallelMetadata(
          (
            reconnectEdge(oldEdge, newConnection, eds) as GunodeNetworkEdge[]
          ).map((e) =>
            e.id === oldEdge.id
              ? { ...e, data: { ...e.data, waypoints: undefined } }
              : e
          )
        )
      );
    },
    [editMode, setEdges]
  );

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: GunodeDeviceNode) => {
      if (!editMode) {
        openDeviceDrawer(node.data.deviceId, "overview");
      }
    },
    [editMode, openDeviceDrawer]
  );

  const onEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: GunodeNetworkEdge) => {
      if (!editMode) return;
      openEdgeEditorById(edge.id);
    },
    [editMode, openEdgeEditorById]
  );

  const handleUpdateEdge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((edge) => {
        if (edge.id !== selectedEdgeId) return edge;
        const isLinkDown = Boolean(edge.data?.isLinkDown);
        const visual = buildEdgeVisualStyle(edgeLinkTypeDraft, isLinkDown);
        return {
          ...edge,
          animated: visual.animated,
          style: visual.style,
          markerEnd: visual.markerEnd,
          data: {
            ...edge.data,
            sourceInterface: sourceIfaceDraft.trim(),
            targetInterface: targetIfaceDraft.trim(),
            linkType: edgeLinkTypeDraft,
          },
        };
      })
    );
    setSelectedEdgeId(null);
  };

  const handleDeleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      assignParallelMetadata(eds.filter((e) => e.id !== selectedEdgeId))
    );
    setSelectedEdgeId(null);
  };

  const handleSaveTopology = async () => {
    if (!activeTopology || saving) return;
    setSaving(true);
    const nodeRecords: TopologyNodeRecord[] = nodes.map((n) => ({
      id: n.id,
      deviceId: n.data.deviceId,
      position: {
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
      },
    }));
    const edgeRecords: TopologyEdgeRecord[] = edges.map((e) => {
      const srcIface = e.data?.sourceInterface?.trim() || undefined;
      const tgtIface = e.data?.targetInterface?.trim() || undefined;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        sourceInterface: srcIface,
        targetInterface: tgtIface,
        waypoints:
          e.data?.waypoints && e.data.waypoints.length > 0
            ? e.data.waypoints.map((w) => ({
                x: Math.round(w.x),
                y: Math.round(w.y),
              }))
            : undefined,
        label:
          srcIface || tgtIface
            ? `${srcIface ?? ""} → ${tgtIface ?? ""}`.trim()
            : undefined,
        linkType: e.data?.linkType ?? "copper",
      };
    });

    const ok = await saveTopologyLayout(
      activeTopology.id,
      nodeRecords,
      edgeRecords
    );
    setSaving(false);
    if (ok) {
      setSelectedEdgeId(null);
      setEditMode(false);
    }
  };

  const handleCancelEdit = () => {
    setSelectedEdgeId(null);
    setEditMode(false);
    hydrateCanvasFromTopology(false);
  };

  const handleAddDeviceToCanvas = useCallback(
    (deviceId: string) => {
      const dev = devices.find((d) => d.id === deviceId);
      if (!dev) return;
      const site = sites.find((s) => s.id === dev.siteId);
      const seq = nodeSeqRef.current++;
      const offset = (seq % 5) * 45;
      const newNode: GunodeDeviceNode = {
        id: `n-${dev.id}-${Date.now().toString(36)}-${seq}`,
        type: "deviceNode",
        position: { x: 160 + offset, y: 120 + offset },
        data: {
          deviceId: dev.id,
          name: dev.name,
          type: dev.type,
          primaryIp: dev.primaryIp,
          siteCode: site?.code ?? "SITE",
          status: dev.status,
          editMode: true,
          onRemove: handleRemoveNode,
        },
      };
      setNodes((nds) => [...nds, newNode]);
      setShowAddDeviceModal(false);
      pushToast({
        title: "Device placed",
        description: `Arrange ${dev.name} and click Save.`,
        variant: "info",
      });
    },
    [devices, sites, handleRemoveNode, setNodes, pushToast]
  );

  const handleCreateTopology = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopoName.trim()) return;
    const created = await createTopology({
      name: newTopoName.trim(),
      siteId: newTopoSite === "all" ? null : newTopoSite,
      description: newTopoDesc.trim() || undefined,
    });
    if (!created) return;
    setNodes([]);
    setEdges([]);
    setSelectedEdgeId(null);
    setActiveTopoId(created.id);
    setNewTopoName("");
    setNewTopoDesc("");
    setShowCreateModal(false);
    setEditMode(true);
  };

  const devicesNotInCanvas = useMemo(() => {
    const presentIds = new Set(nodes.map((n) => n.data.deviceId));
    return devices.filter((d) => !presentIds.has(d.id));
  }, [devices, nodes]);

  if (!hydrated) {
    return (
      <div className="h-[calc(100vh-8rem)] animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] max-w-7xl flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-slate-900 dark:text-white">
              Topology
            </h1>
            <InfoTooltip text="Click a device in View Mode for details. In Edit Mode, drag nodes, connect ports, and click any cable to drag its segments or edit interfaces." />
          </div>

          {visibleTopologies.length > 0 && (
            <select
              value={effectiveTopoId}
              onChange={(e) => {
                setActiveTopoId(e.target.value);
                setEditMode(false);
                setSelectedEdgeId(null);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {visibleTopologies.map((topo) => (
                <option key={topo.id} value={topo.id}>
                  {topo.name}
                </option>
              ))}
            </select>
          )}

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              editMode
                ? "bg-amber-50 text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {editMode ? (
              <>
                <Edit3 className="h-3 w-3" /> Edit Mode
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" /> View Mode
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!editMode ? (
            <>
              {canEdit ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Topology
                  </button>
                  {activeTopology && (
                    <button
                      type="button"
                      onClick={enterEditMode}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Topology
                    </button>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                  <Lock className="h-3.5 w-3.5" /> Read-only
                </span>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowAddDeviceModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Device
              </button>
              <button
                type="button"
                onClick={handleCancelEdit}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveTopology()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    Save
                  </>
                )}
              </button>
              {activeTopology && (
                <button
                  type="button"
                  onClick={() => {
                    void deleteTopology(activeTopology.id);
                    setEditMode(false);
                  }}
                  title="Delete topology"
                  className="rounded-xl p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Interactive Canvas */}
      <div className="relative flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {/* Legend */}
        <div className="pointer-events-none absolute bottom-3 left-14 z-10 hidden items-center gap-3 rounded-lg border border-slate-200/80 bg-white/90 px-3 py-1.5 text-[11px] text-slate-600 shadow-xs backdrop-blur sm:flex dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Online
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-red-500" /> Down
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-sky-600" /> Fiber
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-indigo-600" /> VPN / Inter-Site
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-red-500" /> Link Down
          </span>
        </div>

        {/* Edge Editor Popover (Endpoint Interfaces + Link Type) */}
        {editMode && selectedEdgeId && (() => {
          const selEdge = edges.find((e) => e.id === selectedEdgeId);
          const srcLabel =
            selEdge?.data?.sourceDeviceName ??
            nodes.find((n) => n.id === selEdge?.source)?.data.name ??
            "Source";
          const tgtLabel =
            selEdge?.data?.targetDeviceName ??
            nodes.find((n) => n.id === selEdge?.target)?.data.name ??
            "Target";

          return (
            <form
              onSubmit={handleUpdateEdge}
              className="absolute top-3 right-3 z-20 flex flex-wrap items-end gap-2 rounded-xl border border-indigo-200 bg-white p-3 shadow-lg dark:border-indigo-500/40 dark:bg-slate-900"
            >
              <div>
                <label className="block max-w-[120px] truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {srcLabel}
                </label>
                <input
                  type="text"
                  value={sourceIfaceDraft}
                  onChange={(e) => setSourceIfaceDraft(e.target.value)}
                  placeholder="ether1"
                  className="mt-0.5 w-28 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block max-w-[120px] truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {tgtLabel}
                </label>
                <input
                  type="text"
                  value={targetIfaceDraft}
                  onChange={(e) => setTargetIfaceDraft(e.target.value)}
                  placeholder="Gi0/1"
                  className="mt-0.5 w-28 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Link
                </label>
                <select
                  value={edgeLinkTypeDraft}
                  onChange={(e) =>
                    setEdgeLinkTypeDraft(e.target.value as LinkType)
                  }
                  className="mt-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="copper">Copper</option>
                  <option value="fiber">Fiber</option>
                  <option value="vpn">VPN</option>
                  <option value="wireless">Wireless</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Update
                </button>
                {selEdge?.data?.waypoints &&
                  selEdge.data.waypoints.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateEdgeWaypoints(selectedEdgeId, undefined)
                      }
                      title="Reset manual cable path"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Path
                    </button>
                  )}
                <button
                  type="button"
                  onClick={handleDeleteSelectedEdge}
                  title="Remove link"
                  className="rounded-lg bg-red-50 p-1.5 text-red-600 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={clearSelectedEdge}
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          );
        })()}

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onReconnect={onReconnect}
          edgesReconnectable={editMode}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          onPaneClick={() => {
            if (selectedEdgeId) clearSelectedEdge();
          }}
          nodesDraggable={editMode}
          nodesConnectable={editMode}
          elementsSelectable={true}
          deleteKeyCode={editMode ? ["Backspace", "Delete"] : null}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1.2}
            color="#cbd5e1"
          />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            nodeColor={(node) => {
              const data = node.data as GunodeDeviceNode["data"];
              return data?.status === "down" ? "#ef4444" : "#4f46e5";
            }}
          />
        </ReactFlow>
      </div>

      {/* Create Topology Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateTopology}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                New Topology
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={newTopoName}
                  onChange={(e) => setNewTopoName(e.target.value)}
                  placeholder="Core Interconnect"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Scope
                </label>
                <select
                  value={newTopoSite}
                  onChange={(e) => setNewTopoSite(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">Cross-Site / Interconnect</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Notes (optional)
                </label>
                <textarea
                  rows={2}
                  value={newTopoDesc}
                  onChange={(e) => setNewTopoDesc(e.target.value)}
                  placeholder="Optional diagram notes..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Device Modal */}
      {showAddDeviceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Add Device to Canvas
              </h2>
              <button
                type="button"
                onClick={() => setShowAddDeviceModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
              {devicesNotInCanvas.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 dark:border-slate-800">
                  All inventory devices are already on this canvas.
                </p>
              ) : (
                devicesNotInCanvas.map((dev) => {
                  const site = sites.find((s) => s.id === dev.siteId);
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => handleAddDeviceToCanvas(dev.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {dev.name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {dev.primaryIp} • {site?.code}
                        </p>
                      </div>
                      <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                        + Add
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
