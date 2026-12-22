"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

interface PageTransitionLoaderProps {
  externalLoading?: boolean;
}

/**
 * Smooth centered loading circle + slim top bar during route navigation.
 */
export function PageTransitionLoader({
  externalLoading = false,
}: PageTransitionLoaderProps) {
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);
  const [progress, setProgress] = useState(0);
  const prevPathRef = useRef(pathname);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  // Detect internal <Link> clicks immediately for instant smooth feedback
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;

      const hrefAttr = anchor.getAttribute("href");
      if (!hrefAttr || hrefAttr.startsWith("#") || hrefAttr.startsWith("mailto:")) {
        return;
      }

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        if (nextUrl.pathname === window.location.pathname) return;

        clearTimers();
        setNavigating(true);
        setProgress(35);

        // Smooth mid-progress tick
        hideTimerRef.current = window.setTimeout(() => {
          setProgress(78);
        }, 90);

        // Safety fallback in case navigation is aborted
        safetyTimerRef.current = window.setTimeout(() => {
          setProgress(100);
          window.setTimeout(() => {
            setNavigating(false);
            setProgress(0);
          }, 180);
        }, 2500);
      } catch {
        // Ignore malformed URLs
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      clearTimers();
    };
  }, []);

  // Smooth finish when pathname settles on the new route
  useEffect(() => {
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;

    clearTimers();
    queueMicrotask(() => {
      setNavigating(true);
      setProgress(100);
      hideTimerRef.current = window.setTimeout(() => {
        setNavigating(false);
        setProgress(0);
      }, 280);
    });
  }, [pathname]);

  const visible = navigating || externalLoading;

  return (
    <>
      {/* Slim top progress bar */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed top-0 right-0 left-0 z-[70] h-0.5 transition-opacity duration-200 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      >
        <div
          className="h-full bg-gradient-to-r from-indigo-500 via-sky-500 to-indigo-600 transition-all duration-300 ease-out"
          style={{ width: `${externalLoading && !navigating ? 70 : progress}%` }}
        />
      </div>

      {/* Smooth centered circular loading overlay */}
      <div
        role="status"
        aria-live="polite"
        aria-hidden={!visible}
        className={`pointer-events-none fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/10 backdrop-blur-[1.5px] transition-all duration-200 ease-out dark:bg-slate-950/30 ${
          visible
            ? "scale-100 opacity-100"
            : "scale-95 opacity-0"
        }`}
      >
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-6 py-4 shadow-xl shadow-slate-900/10 backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <span className="absolute inset-0 rounded-full border-[3px] border-indigo-100 dark:border-slate-800" />
            <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent border-t-indigo-600 border-r-indigo-500 dark:border-t-indigo-400 dark:border-r-indigo-400" />
          </div>
          <span className="text-xs font-medium tracking-wide text-slate-600 dark:text-slate-300">
            Loading...
          </span>
        </div>
      </div>
    </>
  );
}
