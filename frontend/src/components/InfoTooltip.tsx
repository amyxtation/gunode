"use client";

import React from "react";

interface InfoTooltipProps {
  text: string;
  position?: "right" | "bottom" | "top";
}

/**
 * Tiny subtle "!" icon that reveals a concise explanation only on hover/focus.
 */
export function InfoTooltip({ text, position = "bottom" }: InfoTooltipProps) {
  const posClasses =
    position === "right"
      ? "left-full top-1/2 ml-2 -translate-y-1/2"
      : position === "top"
        ? "bottom-full left-1/2 mb-2 -translate-x-1/2"
        : "top-full left-1/2 mt-2 -translate-x-1/2";

  return (
    <span
      className="group/tip relative inline-flex shrink-0 items-center"
      onClick={(e) => e.stopPropagation()}
    >
      <span
        tabIndex={0}
        aria-label={text}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-slate-300 bg-slate-100 text-[10px] font-bold leading-none text-slate-500 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-400"
      >
        !
      </span>
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute z-[80] w-52 rounded-lg border border-slate-700/60 bg-slate-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-slate-100 opacity-0 shadow-lg transition-all duration-150 group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100 dark:border-slate-700 dark:bg-slate-800 ${posClasses}`}
      >
        {text}
      </span>
    </span>
  );
}
