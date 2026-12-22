import { Position, getSmoothStepPath } from "@xyflow/react";

export interface RoutePoint {
  x: number;
  y: number;
}

export interface OrthogonalSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  orientation: "H" | "V";
}

export const JUMP_RADIUS = 7;
const CORNER_MARGIN = 12;
const PORT_STUB = 22;

export function getEdgeStepOffset(
  parallelIndex: number,
  parallelCount: number
): number {
  if (parallelCount <= 1) return 26;
  return 22 + parallelIndex * 20;
}

/**
 * Extract the exact orthogonal corner vertices [P0, P1, ..., Pn]
 * from a React Flow getSmoothStepPath SVG string.
 */
export function extractPointsFromSmoothStep(pathD: string): RoutePoint[] {
  const tokens = pathD.match(/[MLQ][^MLQ]*/g);
  if (!tokens) return [];

  const points: RoutePoint[] = [];

  for (const token of tokens) {
    const cmd = token[0];
    const nums = token
      .slice(1)
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n));

    if (cmd === "M" && nums.length >= 2) {
      points.push({ x: nums[0], y: nums[1] });
    } else if (cmd === "Q" && nums.length >= 4) {
      // Q cx cy ex ey -> (cx, cy) is the exact sharp 90° corner vertex
      points.push({ x: nums[0], y: nums[1] });
    } else if (cmd === "L" && nums.length >= 2) {
      // Keep the final endpoint (intermediate L endpoints precede Q corners)
      points.push({ x: nums[0], y: nums[1] });
    }
  }

  // Deduplicate nearly identical / collinear intermediate points produced by L before Q
  const cleaned: RoutePoint[] = [];
  for (const pt of points) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1) {
      continue;
    }
    cleaned.push(pt);
  }

  return removeCollinearPoints(cleaned);
}

/**
 * Remove redundant collinear interior vertices while preserving endpoints.
 */
export function removeCollinearPoints(points: RoutePoint[]): RoutePoint[] {
  if (points.length <= 2) return points;

  const out: RoutePoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const next = points[i + 1];

    const sameX =
      Math.abs(prev.x - curr.x) < 1 && Math.abs(curr.x - next.x) < 1;
    const sameY =
      Math.abs(prev.y - curr.y) < 1 && Math.abs(curr.y - next.y) < 1;
    if (sameX || sameY) continue;

    out.push(curr);
  }
  out.push(points[points.length - 1]);
  return out;
}

function isHorizontalPort(pos: Position): boolean {
  return pos === Position.Left || pos === Position.Right;
}

/**
 * Resolve the full vertex list [source, ...interior, target] for an edge.
 * If custom waypoints exist, anchor the first/last interior points to the live
 * port axes so moving a device node keeps the cable orthogonally attached.
 */
export function resolveEdgeVertices(params: {
  sourceX: number;
  sourceY: number;
  sourcePosition: Position;
  targetX: number;
  targetY: number;
  targetPosition: Position;
  offset: number;
  waypoints?: RoutePoint[];
}): RoutePoint[] {
  const {
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    offset,
    waypoints,
  } = params;

  if (waypoints && waypoints.length > 0) {
    const interior = waypoints.map((w) => ({ x: w.x, y: w.y }));

    // Keep first segment aligned with source port exit direction
    if (isHorizontalPort(sourcePosition)) {
      interior[0].y = sourceY;
    } else {
      interior[0].x = sourceX;
    }

    // Keep last segment aligned with target port entry direction
    const lastIdx = interior.length - 1;
    if (isHorizontalPort(targetPosition)) {
      interior[lastIdx].y = targetY;
    } else {
      interior[lastIdx].x = targetX;
    }

    return [
      { x: sourceX, y: sourceY },
      ...interior,
      { x: targetX, y: targetY },
    ];
  }

  const [basePath] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 10,
    offset,
  });

  return extractPointsFromSmoothStep(basePath);
}

/**
 * Convert an orthogonal vertex list [P0, P1, ..., Pn] into a clean SVG path
 * with rounded quadratic corners (borderRadius).
 */
export function buildRoundedOrthogonalPath(
  points: RoutePoint[],
  borderRadius = 10
): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  const parts: string[] = [`M ${points[0].x} ${points[0].y}`];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 0.5 || len2 < 0.5) {
      parts.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const r = Math.min(borderRadius, len1 / 2, len2 / 2);
    const startX = curr.x - (dx1 / len1) * r;
    const startY = curr.y - (dy1 / len1) * r;
    const endX = curr.x + (dx2 / len2) * r;
    const endY = curr.y + (dy2 / len2) * r;

    parts.push(`L ${startX} ${startY}`);
    parts.push(`Q ${curr.x} ${curr.y} ${endX} ${endY}`);
  }

  const last = points[points.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
}

/**
 * Extract straight H/V segments from a vertex list for crossing detection.
 */
export function extractOrthogonalSegments(
  points: RoutePoint[]
): OrthogonalSegment[] {
  const segs: OrthogonalSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (Math.abs(a.y - b.y) < 1 && Math.abs(b.x - a.x) > 1) {
      segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, orientation: "H" });
    } else if (Math.abs(a.x - b.x) < 1 && Math.abs(b.y - a.y) > 1) {
      segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, orientation: "V" });
    }
  }
  return segs;
}

/**
 * Splice crisp semicircular bridge arcs ("cable jumps") into horizontal L segments
 * wherever they cross vertical segments of other edges.
 */
export function injectCableJumps(
  pathD: string,
  otherVerticalSegments: OrthogonalSegment[]
): string {
  if (otherVerticalSegments.length === 0) return pathD;

  const tokens = pathD.match(/[MLQ][^MLQ]*/g);
  if (!tokens) return pathD;

  const out: string[] = [];
  let cx = 0;
  let cy = 0;

  for (const token of tokens) {
    const cmd = token[0];
    const nums = token
      .slice(1)
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n));

    if (cmd === "M" && nums.length >= 2) {
      cx = nums[0];
      cy = nums[1];
      out.push(`M ${cx} ${cy}`);
    } else if (cmd === "L" && nums.length >= 2) {
      const nx = nums[0];
      const ny = nums[1];

      if (Math.abs(ny - cy) < 0.5 && Math.abs(nx - cx) > JUMP_RADIUS * 2 + 8) {
        const minX = Math.min(cx, nx);
        const maxX = Math.max(cx, nx);
        const goingRight = nx > cx;

        const crossings: number[] = [];
        for (const v of otherVerticalSegments) {
          const vx = v.x1;
          const vMinY = Math.min(v.y1, v.y2);
          const vMaxY = Math.max(v.y1, v.y2);

          if (
            vx > minX + CORNER_MARGIN &&
            vx < maxX - CORNER_MARGIN &&
            cy > vMinY + 4 &&
            cy < vMaxY - 4
          ) {
            crossings.push(vx);
          }
        }

        if (crossings.length === 0) {
          out.push(`L ${nx} ${ny}`);
        } else {
          crossings.sort((a, b) => (goingRight ? a - b : b - a));
          const deduped: number[] = [];
          for (const x of crossings) {
            const last = deduped[deduped.length - 1];
            if (last === undefined || Math.abs(x - last) >= JUMP_RADIUS * 2 + 3) {
              deduped.push(x);
            }
          }

          for (const x of deduped) {
            const startX = goingRight ? x - JUMP_RADIUS : x + JUMP_RADIUS;
            const endX = goingRight ? x + JUMP_RADIUS : x - JUMP_RADIUS;
            const sweep = goingRight ? 1 : 0;
            out.push(`L ${startX} ${cy}`);
            out.push(
              `A ${JUMP_RADIUS} ${JUMP_RADIUS} 0 0 ${sweep} ${endX} ${cy}`
            );
          }
          out.push(`L ${nx} ${ny}`);
        }
      } else {
        out.push(`L ${nx} ${ny}`);
      }

      cx = nx;
      cy = ny;
    } else if (cmd === "Q" && nums.length >= 4) {
      out.push(`Q ${nums[0]} ${nums[1]} ${nums[2]} ${nums[3]}`);
      cx = nums[2];
      cy = nums[3];
    } else {
      out.push(token);
    }
  }

  return out.join(" ");
}

/**
 * Prepare a polyline for dragging segment `segIndex` (`points[segIndex] -> points[segIndex + 1]`).
 * If the dragged segment touches a fixed port endpoint (first or last segment),
 * insert a clean orthogonal stub ONCE at drag start so dragging bends smoothly
 * without ever detaching from the port.
 */
export function prepareSegmentDrag(
  points: RoutePoint[],
  segIndex: number,
  sourcePosition: Position,
  targetPosition: Position
): { points: RoutePoint[]; activeSegIndex: number; orientation: "H" | "V" } {
  const pts = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const a = pts[segIndex];
  const b = pts[segIndex + 1];
  const orientation: "H" | "V" =
    Math.abs(a.y - b.y) <= Math.abs(a.x - b.x) ? "H" : "V";

  let activeIdx = segIndex;

  // If dragging the first segment attached to Source, insert a short stub from Source
  if (activeIdx === 0) {
    const stubDir =
      sourcePosition === Position.Right
        ? { x: PORT_STUB, y: 0 }
        : sourcePosition === Position.Left
          ? { x: -PORT_STUB, y: 0 }
          : sourcePosition === Position.Bottom
            ? { x: 0, y: PORT_STUB }
            : { x: 0, y: -PORT_STUB };

    const stubPt = {
      x: Math.round(pts[0].x + stubDir.x),
      y: Math.round(pts[0].y + stubDir.y),
    };
    const jogPt = { x: stubPt.x, y: stubPt.y };
    pts.splice(1, 0, stubPt, jogPt);
    activeIdx = 2;
  }

  // If dragging the last segment attached to Target, insert a short stub before Target
  if (activeIdx === pts.length - 2) {
    const last = pts[pts.length - 1];
    const stubDir =
      targetPosition === Position.Right
        ? { x: PORT_STUB, y: 0 }
        : targetPosition === Position.Left
          ? { x: -PORT_STUB, y: 0 }
          : targetPosition === Position.Bottom
            ? { x: 0, y: PORT_STUB }
            : { x: 0, y: -PORT_STUB };

    const stubPt = {
      x: Math.round(last.x + stubDir.x),
      y: Math.round(last.y + stubDir.y),
    };
    const jogPt = { x: stubPt.x, y: stubPt.y };
    pts.splice(pts.length - 1, 0, jogPt, stubPt);
  }

  return { points: pts, activeSegIndex: activeIdx, orientation };
}

/**
 * Slide the active orthogonal segment (`points[activeSegIndex] -> points[activeSegIndex + 1]`)
 * to the pointer position along its perpendicular axis.
 */
export function applySegmentDrag(
  basePoints: RoutePoint[],
  activeSegIndex: number,
  orientation: "H" | "V",
  pointer: RoutePoint
): RoutePoint[] {
  const pts = basePoints.map((p) => ({ x: p.x, y: p.y }));
  if (activeSegIndex <= 0 || activeSegIndex >= pts.length - 2) {
    return pts.slice(1, -1);
  }

  if (orientation === "H") {
    const newY = Math.round(pointer.y);
    pts[activeSegIndex].y = newY;
    pts[activeSegIndex + 1].y = newY;
  } else {
    const newX = Math.round(pointer.x);
    pts[activeSegIndex].x = newX;
    pts[activeSegIndex + 1].x = newX;
  }

  return pts.slice(1, -1);
}

/**
 * Insert a new split bend at the midpoint of segment `segIndex` so the user
 * can create additional custom detours around obstacles.
 */
export function splitSegmentAtMidpoint(
  points: RoutePoint[],
  segIndex: number
): RoutePoint[] {
  const pts = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const a = pts[segIndex];
  const b = pts[segIndex + 1];
  if (!a || !b) return pts.slice(1, -1);

  const midX = Math.round((a.x + b.x) / 2);
  const midY = Math.round((a.y + b.y) / 2);
  const isHoriz = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);

  // Offset a small orthogonal jog (24px) so the new bend is immediately visible and grabbable
  if (isHoriz) {
    pts.splice(
      segIndex + 1,
      0,
      { x: midX - 18, y: a.y },
      { x: midX - 18, y: a.y - 24 },
      { x: midX + 18, y: a.y - 24 },
      { x: midX + 18, y: a.y }
    );
  } else {
    pts.splice(
      segIndex + 1,
      0,
      { x: a.x, y: midY - 18 },
      { x: a.x + 24, y: midY - 18 },
      { x: a.x + 24, y: midY + 18 },
      { x: a.x, y: midY + 18 }
    );
  }

  return pts.slice(1, -1);
}
