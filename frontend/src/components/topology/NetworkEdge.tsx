"use client";

import React, { memo, useEffect, useMemo, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  useEdgesStore,
  useNodesStore,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type EdgesStore,
  type NodesStore,
} from "@xyflow/react";
import { MoveHorizontal, MoveVertical } from "lucide-react";
import {
  applySegmentDrag,
  buildRoundedOrthogonalPath,
  extractOrthogonalSegments,
  getEdgeStepOffset,
  injectCableJumps,
  prepareSegmentDrag,
  removeCollinearPoints,
  resolveEdgeVertices,
  splitSegmentAtMidpoint,
  type OrthogonalSegment,
  type RoutePoint,
} from "@/lib/topology-routing";

export interface NetworkEdgeData extends Record<string, unknown> {
  linkType?: "fiber" | "copper" | "vpn" | "wireless";
  sourceInterface?: string;
  targetInterface?: string;
  sourceDeviceName?: string;
  targetDeviceName?: string;
  waypoints?: RoutePoint[];
  isLinkDown?: boolean;
  editMode?: boolean;
  isSelected?: boolean;
  parallelIndex?: number;
  parallelCount?: number;
  onSelectEdge?: (edgeId: string) => void;
  onUpdateWaypoints?: (edgeId: string, waypoints: RoutePoint[] | undefined) => void;
}

export type GunodeNetworkEdge = Edge<NetworkEdgeData, "networkEdge">;

/**
 * Compute neat anchor styling for an interface badge near a device port.
 * Center top/bottom ports (top-2 / bottom-2) stagger slightly outward so 3 adjacent
 * top/bottom labels never collide.
 */
function getPortLabelStyle(
  x: number,
  y: number,
  position: Position,
  handleId?: string | null
): React.CSSProperties {
  const isMiddleVertical = handleId === "top-2" || handleId === "bottom-2";

  switch (position) {
    case Position.Left:
      return {
        transform: `translate(-100%, -50%) translate(${x - 10}px, ${y}px)`,
      };
    case Position.Right:
      return {
        transform: `translate(0%, -50%) translate(${x + 10}px, ${y}px)`,
      };
    case Position.Top: {
      const dy = isMiddleVertical ? 30 : 12;
      return {
        transform: `translate(-50%, -100%) translate(${x}px, ${y - dy}px)`,
      };
    }
    case Position.Bottom:
    default: {
      const dy = isMiddleVertical ? 30 : 12;
      return {
        transform: `translate(-50%, 0%) translate(${x}px, ${y + dy}px)`,
      };
    }
  }
}

const selectEdges = (state: EdgesStore) => state.edges;
const selectNodeLookup = (state: NodesStore) => state.nodeLookup;

function resolveHandleEndpoint(
  nodeLookup: NodesStore["nodeLookup"],
  nodeId: string,
  handleId: string | null | undefined,
  fallbackPosition: Position
): { x: number; y: number; position: Position } | null {
  const internalNode = nodeLookup.get(nodeId);
  if (!internalNode) return null;

  const pos = internalNode.internals.positionAbsolute;
  const allHandles = [
    ...(internalNode.internals.handleBounds?.source ?? []),
    ...(internalNode.internals.handleBounds?.target ?? []),
  ];
  const handle =
    allHandles.find((h) => h.id === handleId) ?? allHandles[0] ?? null;

  if (!handle) {
    return {
      x: pos.x + (internalNode.measured.width ?? 208) / 2,
      y: pos.y + (internalNode.measured.height ?? 92) / 2,
      position: fallbackPosition,
    };
  }

  return {
    x: pos.x + handle.x + handle.width / 2,
    y: pos.y + handle.y + handle.height / 2,
    position: handle.position,
  };
}

function NetworkEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  targetHandleId,
  style,
  markerEnd,
  selected,
  data,
}: EdgeProps<GunodeNetworkEdge>) {
  const edges = useEdgesStore(selectEdges);
  const nodeLookup = useNodesStore(selectNodeLookup);
  const { screenToFlowPosition } = useReactFlow();

  const [activeDrag, setActiveDrag] = useState<{
    segIndex: number;
    basePoints: RoutePoint[];
    activeSegIndex: number;
    orientation: "H" | "V";
    startClientX: number;
    startClientY: number;
    allowClickToSelect: boolean;
  } | null>(null);

  const editMode = Boolean(data?.editMode);
  const onSelectEdge = data?.onSelectEdge;
  const onUpdateWaypoints = data?.onUpdateWaypoints;

  useEffect(() => {
    if (!activeDrag) return;
    let hasMoved = false;

    const onWindowPointerMove = (moveEvent: PointerEvent) => {
      const dist = Math.hypot(
        moveEvent.clientX - activeDrag.startClientX,
        moveEvent.clientY - activeDrag.startClientY
      );
      if (!hasMoved && dist < 3) return;
      hasMoved = true;

      const flowPt = screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      const nextWaypoints = applySegmentDrag(
        activeDrag.basePoints,
        activeDrag.activeSegIndex,
        activeDrag.orientation,
        flowPt
      );
      onUpdateWaypoints?.(id, nextWaypoints);
    };

    const onWindowPointerUp = (upEvent: PointerEvent) => {
      if (hasMoved) {
        const flowPt = screenToFlowPosition({
          x: upEvent.clientX,
          y: upEvent.clientY,
        });
        const rawWaypoints = applySegmentDrag(
          activeDrag.basePoints,
          activeDrag.activeSegIndex,
          activeDrag.orientation,
          flowPt
        );
        const full = removeCollinearPoints([
          { x: sourceX, y: sourceY },
          ...rawWaypoints,
          { x: targetX, y: targetY },
        ]);
        const cleanedWaypoints = full.slice(1, -1);
        onUpdateWaypoints?.(
          id,
          cleanedWaypoints.length > 0 ? cleanedWaypoints : undefined
        );
      } else if (activeDrag.allowClickToSelect) {
        onSelectEdge?.(id);
      }
      setActiveDrag(null);
    };

    window.addEventListener("pointermove", onWindowPointerMove, true);
    window.addEventListener("pointerup", onWindowPointerUp, true);
    window.addEventListener("pointercancel", onWindowPointerUp, true);

    return () => {
      window.removeEventListener("pointermove", onWindowPointerMove, true);
      window.removeEventListener("pointerup", onWindowPointerUp, true);
      window.removeEventListener("pointercancel", onWindowPointerUp, true);
    };
  }, [
    activeDrag,
    id,
    onSelectEdge,
    onUpdateWaypoints,
    screenToFlowPosition,
    sourceX,
    sourceY,
    targetX,
    targetY,
  ]);
  const isEdgeSelected = Boolean(selected || data?.isSelected);
  const parallelIndex = data?.parallelIndex ?? 0;
  const parallelCount = data?.parallelCount ?? 1;
  const offset = getEdgeStepOffset(parallelIndex, parallelCount);
  const customWaypoints = data?.waypoints;

  // Resolve full orthogonal vertices [source, ...interior, target]
  const vertices = useMemo(
    () =>
      resolveEdgeVertices({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        offset,
        waypoints: customWaypoints,
      }),
    [
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      offset,
      customWaypoints,
    ]
  );

  const basePath = useMemo(
    () => buildRoundedOrthogonalPath(vertices, 10),
    [vertices]
  );

  // Collect vertical segments of all other edges (including their custom waypoints) for bridge jumps
  const finalPath = useMemo(() => {
    const myIndex = edges.findIndex((e) => e.id === id);
    const otherVerticals: OrthogonalSegment[] = [];

    for (let i = 0; i < edges.length; i++) {
      if (i === myIndex) continue;
      const other = edges[i];
      const oSrc = resolveHandleEndpoint(
        nodeLookup,
        other.source,
        other.sourceHandle,
        Position.Bottom
      );
      const oTgt = resolveHandleEndpoint(
        nodeLookup,
        other.target,
        other.targetHandle,
        Position.Top
      );
      if (!oSrc || !oTgt) continue;

      const oData = other.data as NetworkEdgeData | undefined;
      const oOffset = getEdgeStepOffset(
        oData?.parallelIndex ?? 0,
        oData?.parallelCount ?? 1
      );

      const otherVertices = resolveEdgeVertices({
        sourceX: oSrc.x,
        sourceY: oSrc.y,
        sourcePosition: oSrc.position,
        targetX: oTgt.x,
        targetY: oTgt.y,
        targetPosition: oTgt.position,
        offset: oOffset,
        waypoints: oData?.waypoints,
      });

      const segs = extractOrthogonalSegments(otherVertices);
      for (const s of segs) {
        if (s.orientation === "V") {
          otherVerticals.push(s);
        }
      }
    }

    return injectCableJumps(basePath, otherVerticals);
  }, [basePath, edges, id, nodeLookup]);

  // All segments along this cable (used for both direct cable dragging and visible pill handles)
  const segments = useMemo(() => {
    const list: Array<{
      segIndex: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      midX: number;
      midY: number;
      orientation: "H" | "V";
      length: number;
    }> = [];

    for (let i = 0; i < vertices.length - 1; i++) {
      const a = vertices[i];
      const b = vertices[i + 1];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 10) continue;
      const orientation: "H" | "V" =
        Math.abs(a.y - b.y) <= Math.abs(a.x - b.x) ? "H" : "V";
      list.push({
        segIndex: i,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        orientation,
        length,
      });
    }
    return list;
  }, [vertices]);

  const startSegmentDrag = (
    e: React.PointerEvent<Element>,
    segIndex: number,
    allowClickToSelect: boolean
  ) => {
    if (!editMode || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const prepared = prepareSegmentDrag(
      vertices,
      segIndex,
      sourcePosition,
      targetPosition
    );

    onSelectEdge?.(id);
    setActiveDrag({
      segIndex,
      basePoints: prepared.points,
      activeSegIndex: prepared.activeSegIndex,
      orientation: prepared.orientation,
      startClientX: e.clientX,
      startClientY: e.clientY,
      allowClickToSelect,
    });
  };

  const handleSegmentDoubleClick = (
    e: React.MouseEvent<Element>,
    segIndex: number
  ) => {
    if (!editMode) return;
    e.stopPropagation();
    const nextWaypoints = splitSegmentAtMidpoint(vertices, segIndex);
    data?.onUpdateWaypoints?.(id, nextWaypoints);
    data?.onSelectEdge?.(id);
  };

  const stopMousePropagation = (e: React.MouseEvent) => {
    if (!editMode) return;
    e.stopPropagation();
  };

  const isDown = Boolean(data?.isLinkDown);
  const isVpn = data?.linkType === "vpn";
  const isFiber = data?.linkType === "fiber";
  const sourceIface = data?.sourceInterface?.trim() ?? "";
  const targetIface = data?.targetInterface?.trim() ?? "";

  const pillTone = isDown
    ? "border-red-300 bg-red-50/95 text-red-700 dark:border-red-500/50 dark:bg-red-950/90 dark:text-red-300"
    : isEdgeSelected
      ? "border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200"
      : isVpn
        ? "border-indigo-200 bg-indigo-50/95 text-indigo-700 dark:border-indigo-500/40 dark:bg-slate-900/95 dark:text-indigo-300"
        : isFiber
          ? "border-sky-200 bg-sky-50/95 text-sky-700 dark:border-sky-500/40 dark:bg-slate-900/95 dark:text-sky-300"
          : "border-slate-200/90 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200";

  const handleLabelClick = (e: React.MouseEvent) => {
    if (!editMode) return;
    e.stopPropagation();
    data?.onSelectEdge?.(id);
  };

  return (
    <>
      {/* Subtle background gap casing so crossing cables always stay visually separated */}
      <path
        d={finalPath}
        fill="none"
        strokeWidth={8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none stroke-white/90 dark:stroke-slate-900/90"
      />

      <BaseEdge
        id={id}
        path={finalPath}
        markerEnd={markerEnd}
        interactionWidth={editMode ? 0 : 16}
        style={{
          ...style,
          strokeWidth: isEdgeSelected ? 3 : style?.strokeWidth ?? 2,
        }}
      />

      {/* Direct draggable hit targets along every cable segment in Edit Mode */}
      {editMode &&
        segments.map((seg) => (
          <line
            key={`${id}-hit-${seg.segIndex}`}
            x1={seg.x1}
            y1={seg.y1}
            x2={seg.x2}
            y2={seg.y2}
            stroke="rgba(0, 0, 0, 0)"
            strokeWidth={18}
            style={{
              pointerEvents: "stroke",
              cursor: seg.orientation === "H" ? "ns-resize" : "ew-resize",
            }}
            className="nodrag nopan"
            onMouseDown={stopMousePropagation}
            onPointerDown={(e) => startSegmentDrag(e, seg.segIndex, true)}
            onDoubleClick={(e) => handleSegmentDoubleClick(e, seg.segIndex)}
          />
        ))}

      <EdgeLabelRenderer>
        {/* Visible pill drag handles on segments when cable is selected in Edit Mode */}
        {editMode &&
          isEdgeSelected &&
          segments
            .filter((seg) => seg.length >= 22)
            .map((seg) => (
              <button
                key={`${id}-handle-${seg.segIndex}`}
                type="button"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  transform: `translate(-50%, -50%) translate(${seg.midX}px, ${seg.midY}px)`,
                  pointerEvents: "all",
                  cursor: seg.orientation === "H" ? "ns-resize" : "ew-resize",
                }}
                onMouseDown={stopMousePropagation}
                onPointerDown={(e) => startSegmentDrag(e, seg.segIndex, false)}
                onDoubleClick={(e) => handleSegmentDoubleClick(e, seg.segIndex)}
                onClick={(e) => e.stopPropagation()}
                title={
                  seg.orientation === "H"
                    ? "Drag up/down to move segment • Double-click to add bend"
                    : "Drag left/right to move segment • Double-click to add bend"
                }
                className={`nodrag nopan z-20 flex items-center justify-center rounded-full border-2 border-white shadow-md transition-transform dark:border-slate-900 ${
                  seg.orientation === "H" ? "h-4 w-6" : "h-6 w-4"
                } ${
                  activeDrag?.segIndex === seg.segIndex
                    ? "scale-115 bg-indigo-700 text-white"
                    : "bg-indigo-600/95 text-white hover:scale-110 hover:bg-indigo-700"
                }`}
              >
                {seg.orientation === "H" ? (
                  <MoveVertical className="h-2.5 w-2.5" />
                ) : (
                  <MoveHorizontal className="h-2.5 w-2.5" />
                )}
              </button>
            ))}

        {/* Source device interface label */}
        {sourceIface && (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              ...getPortLabelStyle(
                sourceX,
                sourceY,
                sourcePosition,
                sourceHandleId
              ),
              pointerEvents: editMode ? "all" : "none",
            }}
            onMouseDown={stopMousePropagation}
            onClick={handleLabelClick}
            title={
              data?.sourceDeviceName
                ? `${data.sourceDeviceName}: ${sourceIface}`
                : sourceIface
            }
            className={`nodrag nopan z-10 max-w-[92px] truncate rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] leading-none font-semibold shadow-2xs backdrop-blur-[2px] transition ${pillTone} ${
              editMode ? "cursor-pointer hover:border-indigo-500" : ""
            }`}
          >
            {sourceIface}
          </div>
        )}

        {/* Target device interface label */}
        {targetIface && (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              ...getPortLabelStyle(
                targetX,
                targetY,
                targetPosition,
                targetHandleId
              ),
              pointerEvents: editMode ? "all" : "none",
            }}
            onMouseDown={stopMousePropagation}
            onClick={handleLabelClick}
            title={
              data?.targetDeviceName
                ? `${data.targetDeviceName}: ${targetIface}`
                : targetIface
            }
            className={`nodrag nopan z-10 max-w-[92px] truncate rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] leading-none font-semibold shadow-2xs backdrop-blur-[2px] transition ${pillTone} ${
              editMode ? "cursor-pointer hover:border-indigo-500" : ""
            }`}
          >
            {targetIface}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export const NetworkEdge = memo(NetworkEdgeComponent);
