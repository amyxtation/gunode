"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MetricPoint } from "@/lib/monitoring-series";

interface SeriesConfig {
  label: string;
  color: string;
  unit: string;
}

interface MinimalMetricChartProps {
  title: string;
  subtitle?: string;
  data: MetricPoint[];
  primary: SeriesConfig;
  secondary?: SeriesConfig;
  fixedMax?: number;
  downNotice?: string | null;
  embedded?: boolean;
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    path += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return path;
}

export function MinimalMetricChart({
  title,
  subtitle,
  data,
  primary,
  secondary,
  fixedMax,
  downNotice,
  embedded = false,
}: MinimalMetricChartProps) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(460);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const next = Math.round(entry.contentRect.width);
      if (next > 0) {
        setMeasuredWidth((prev) => (prev === next ? prev : next));
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = Math.max(200, measuredWidth);
  const height = 156;
  const padX = 2;
  const padTop = 14;
  const padBottom = 18;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const { maxVal, p1Coords, p2Coords, p1Stats, p2Stats } = useMemo(() => {
    const allV1 = data.map((d) => d.v1);
    const allV2 = secondary ? data.map((d) => d.v2 ?? 0) : [];
    const peakData = Math.max(...allV1, ...allV2, 1);
    const computedMax = fixedMax ?? Math.ceil(peakData * 1.18);

    const xFor = (idx: number) =>
      padX + (idx / Math.max(1, data.length - 1)) * chartW;
    const yFor = (val: number) =>
      padTop + chartH - (Math.min(computedMax, Math.max(0, val)) / computedMax) * chartH;

    const coords1 = data.map((d, i) => ({ x: xFor(i), y: yFor(d.v1) }));
    const coords2 = secondary
      ? data.map((d, i) => ({ x: xFor(i), y: yFor(d.v2 ?? 0) }))
      : [];

    const avg1 =
      allV1.length > 0
        ? allV1.reduce((a, b) => a + b, 0) / allV1.length
        : 0;
    const avg2 =
      allV2.length > 0
        ? allV2.reduce((a, b) => a + b, 0) / allV2.length
        : 0;

    return {
      maxVal: computedMax,
      p1Coords: coords1,
      p2Coords: coords2,
      p1Stats: {
        current: allV1[allV1.length - 1] ?? 0,
        avg: avg1,
        max: Math.max(...allV1, 0),
      },
      p2Stats: secondary
        ? {
            current: allV2[allV2.length - 1] ?? 0,
            avg: avg2,
            max: Math.max(...allV2, 0),
          }
        : null,
    };
  }, [data, secondary, fixedMax, chartW, chartH]);

  const p1Line = useMemo(() => buildSmoothPath(p1Coords), [p1Coords]);
  const p2Line = useMemo(() => buildSmoothPath(p2Coords), [p2Coords]);

  const baselineY = padTop + chartH;
  const p1Area =
    p1Coords.length > 1
      ? `${p1Line} L ${p1Coords[p1Coords.length - 1].x.toFixed(1)} ${baselineY} L ${p1Coords[0].x.toFixed(1)} ${baselineY} Z`
      : "";
  const p2Area =
    secondary && p2Coords.length > 1
      ? `${p2Line} L ${p2Coords[p2Coords.length - 1].x.toFixed(1)} ${baselineY} L ${p2Coords[0].x.toFixed(1)} ${baselineY} Z`
      : "";

  const activePoint =
    hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const activeCoord1 =
    hoverIdx !== null && p1Coords[hoverIdx] ? p1Coords[hoverIdx] : null;
  const activeCoord2 =
    hoverIdx !== null && p2Coords[hoverIdx] ? p2Coords[hoverIdx] : null;

  const formatVal = (v: number, unit: string) => {
    if (unit === "%") return `${Math.round(v)}%`;
    return `${Number(v.toFixed(1))} ${unit}`;
  };

  return (
    <div
      className={
        embedded
          ? "flex flex-1 flex-col"
          : "flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
      }
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
          )}
        </div>

        {/* Minimal legend with live or hovered value */}
        <div className="flex items-center gap-3 text-right">
          <div>
            <div className="flex items-center justify-end gap-1.5 text-[10px] font-medium text-slate-400">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: primary.color }}
              />
              {primary.label}
            </div>
            <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
              {formatVal(
                activePoint ? activePoint.v1 : p1Stats.current,
                primary.unit
              )}
            </p>
          </div>

          {secondary && p2Stats && (
            <div>
              <div className="flex items-center justify-end gap-1.5 text-[10px] font-medium text-slate-400">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: secondary.color }}
                />
                {secondary.label}
              </div>
              <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                {formatVal(
                  activePoint ? (activePoint.v2 ?? 0) : p2Stats.current,
                  secondary.unit
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* SVG Graph */}
      <div ref={chartContainerRef} className="relative mt-3 w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          className="block w-full overflow-visible select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
            const ratio = Math.min(
              1,
              Math.max(0, (relX - padX) / Math.max(1, chartW))
            );
            const idx = Math.round(ratio * (data.length - 1));
            setHoverIdx(idx);
          }}
        >
          <defs>
            <linearGradient id={`grad1-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primary.color} stopOpacity="0.24" />
              <stop offset="100%" stopColor={primary.color} stopOpacity="0.01" />
            </linearGradient>
            {secondary && (
              <linearGradient id={`grad2-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={secondary.color}
                  stopOpacity="0.16"
                />
                <stop
                  offset="100%"
                  stopColor={secondary.color}
                  stopOpacity="0.01"
                />
              </linearGradient>
            )}
          </defs>

          {/* Ultra-minimal horizontal guide lines (only 3 hairlines) */}
          {[0, 0.5, 1].map((step) => {
            const y = padTop + chartH * step;
            return (
              <line
                key={step}
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-slate-100 dark:text-slate-800/80"
                strokeWidth="1"
              />
            );
          })}

          {/* Area fills */}
          {p2Area && (
            <path d={p2Area} fill={`url(#grad2-${uid})`} />
          )}
          {p1Area && (
            <path d={p1Area} fill={`url(#grad1-${uid})`} />
          )}

          {/* Smooth strokes */}
          {secondary && p2Line && (
            <path
              d={p2Line}
              fill="none"
              stroke={secondary.color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {p1Line && (
            <path
              d={p1Line}
              fill="none"
              stroke={primary.color}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover vertical guide & active dots */}
          {activeCoord1 && (
            <>
              <line
                x1={activeCoord1.x}
                x2={activeCoord1.x}
                y1={padTop}
                y2={baselineY}
                stroke="currentColor"
                className="text-slate-300 dark:text-slate-600"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              {activeCoord2 && secondary && (
                <circle
                  cx={activeCoord2.x}
                  cy={activeCoord2.y}
                  r="4"
                  fill={secondary.color}
                  stroke="#ffffff"
                  strokeWidth="1.8"
                />
              )}
              <circle
                cx={activeCoord1.x}
                cy={activeCoord1.y}
                r="4.5"
                fill={primary.color}
                stroke="#ffffff"
                strokeWidth="1.8"
              />
            </>
          )}

          {/* Minimal X-axis labels (start, mid, end) */}
          {data.length > 2 &&
            [0, Math.floor(data.length / 2), data.length - 1].map((idx) => {
              const coord = p1Coords[idx];
              if (!coord) return null;
              const anchor =
                idx === 0
                  ? "start"
                  : idx === data.length - 1
                    ? "end"
                    : "middle";
              return (
                <text
                  key={idx}
                  x={coord.x}
                  y={height - 2}
                  textAnchor={anchor}
                  className="fill-slate-400 font-mono text-[9px]"
                >
                  {data[idx].label}
                </text>
              );
            })}
        </svg>

        {/* Floating timestamp badge on hover */}
        {activePoint && activeCoord1 && (
          <div
            className="pointer-events-none absolute top-0 rounded-lg border border-slate-200 bg-white/95 px-2 py-1 font-mono text-[10px] font-semibold text-slate-700 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200"
            style={{
              left: `${Math.min(Math.max(0, width - 76), Math.max(0, activeCoord1.x - 32))}px`,
            }}
          >
            {activePoint.label}
          </div>
        )}

        {downNotice && (
          <div className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">
            {downNotice}
          </div>
        )}
      </div>

      {/* Footer Micro-Stats */}
      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-400 dark:border-slate-800">
        <span>
          Avg:{" "}
          <strong className="text-slate-600 dark:text-slate-300">
            {formatVal(p1Stats.avg, primary.unit)}
          </strong>
        </span>
        <span>
          Peak:{" "}
          <strong className="text-slate-600 dark:text-slate-300">
            {formatVal(p1Stats.max, primary.unit)}
          </strong>
        </span>
        <span>Scale: 0–{maxVal}</span>
      </div>
    </div>
  );
}
