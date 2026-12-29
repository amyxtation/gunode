"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Building2,
  Grid3x3,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useGunode } from "@/context/GunodeContext";
import { DeviceSlideOver } from "@/components/DeviceSlideOver";
import { InfoTooltip } from "@/components/InfoTooltip";
import { LoginView } from "@/components/LoginView";
import { PageTransitionLoader } from "@/components/PageTransitionLoader";
import { ToastContainer } from "@/components/ToastContainer";

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  tip?: string;
  requireCanViewUsers?: boolean;
}> = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sites", label: "Sites", icon: Building2 },
  {
    href: "/topology",
    label: "Topology",
    icon: Network,
    tip: "Interactive network diagram between devices and sites.",
  },
  {
    href: "/ipam",
    label: "IPAM",
    icon: Grid3x3,
    tip: "IP Address Management — VLAN subnets and visual IP grid.",
  },
  {
    href: "/devices",
    label: "Devices & Vault",
    icon: KeyRound,
    tip: "Device inventory and encrypted access credentials.",
  },
  {
    href: "/monitoring",
    label: "Monitoring",
    icon: Activity,
    tip: "Live status, alerts, and telemetry graphs.",
  },
  {
    href: "/users",
    label: "User Management",
    icon: Users,
    tip: "Manage application accounts and roles.",
    requireCanViewUsers: true,
  },
  { href: "/settings", label: "Settings & Logs", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    hydrated,
    isAuthenticated,
    isLoadingApi,
    dataMode,
    logout,
    switchToApiLogin,
    sites,
    selectedSiteId,
    setSelectedSiteId,
    devices,
    theme,
    toggleTheme,
    activeUser,
    canViewUsers,
    globalSearch,
    setGlobalSearch,
    openDeviceDrawer,
  } = useGunode();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem("gunode_sidebar_collapsed") === "1") {
          setSidebarCollapsed(true);
        }
      } catch {
        // Ignore storage error
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "gunode_sidebar_collapsed",
          next ? "1" : "0"
        );
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  if (hydrated && !isAuthenticated) {
    return (
      <>
        <LoginView />
        <ToastContainer />
      </>
    );
  }

  const downCount = devices.filter(
    (d) =>
      d.status === "down" &&
      (selectedSiteId === "all" || d.siteId === selectedSiteId)
  ).length;

  const quickSearchResults =
    globalSearch.trim().length > 0
      ? devices
          .filter((d) => {
            const q = globalSearch.toLowerCase();
            return (
              d.name.toLowerCase().includes(q) ||
              d.primaryIp.toLowerCase().includes(q) ||
              (d.vendor ?? "").toLowerCase().includes(q) ||
              (d.model ?? "").toLowerCase().includes(q)
            );
          })
          .slice(0, 6)
      : [];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar (Sticky full viewport height + Collapsible) */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex dark:border-slate-800 dark:bg-slate-900 ${
          sidebarCollapsed ? "w-[72px]" : "w-64"
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-slate-200 dark:border-slate-800 ${
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={sidebarCollapsed ? toggleSidebar : undefined}
              title={sidebarCollapsed ? "Expand sidebar" : "Gunode"}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                sidebarCollapsed
                  ? "hover:bg-slate-100 dark:hover:bg-slate-800"
                  : "cursor-default"
              }`}
            >
              <Image
                src="/gunode.png"
                alt="Gunode"
                width={36}
                height={36}
                priority
                className="h-9 w-9 object-contain"
              />
            </button>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block truncate text-base font-bold tracking-tight text-slate-900 dark:text-white">
                  Gunode
                </span>
                <span className="block truncate text-[11px] font-medium text-slate-400">
                  Network & IPAM
                </span>
              </div>
            )}
          </div>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex shrink-0 justify-center border-b border-slate-100 py-2 dark:border-slate-800/80">
            <button
              type="button"
              onClick={toggleSidebar}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        <nav
          className={`flex-1 space-y-1 overflow-visible py-4 ${
            sidebarCollapsed ? "px-2" : "px-3"
          }`}
        >
          {NAV_ITEMS.filter(
            (item) => !item.requireCanViewUsers || canViewUsers
          ).map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            if (sidebarCollapsed) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  aria-label={item.label}
                  className={`relative flex items-center justify-center rounded-xl py-2.5 transition ${
                    active
                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? "text-indigo-600 dark:text-indigo-400"
                        : "text-slate-400"
                    }`}
                  />
                  {(item.href === "/" || item.href === "/monitoring") &&
                    downCount > 0 && (
                      <span className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-slate-900" />
                    )}
                </Link>
              );
            }

            return (
              <div
                key={item.href}
                className={`group flex items-center gap-1 rounded-xl pr-2 transition ${
                  active
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
                }`}
              >
                <Link
                  href={item.href}
                  className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-sm font-medium"
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? "text-indigo-600 dark:text-indigo-400"
                        : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>

                {item.tip && <InfoTooltip text={item.tip} position="right" />}

                {(item.href === "/" || item.href === "/monitoring") &&
                  downCount > 0 && (
                    <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-700 dark:bg-red-500/20 dark:text-red-300">
                      {downCount}
                    </span>
                  )}
              </div>
            );
          })}
        </nav>

        {/* Active User Footer (Always pinned to viewport bottom) */}
        <div
          className={`shrink-0 border-t border-slate-200 dark:border-slate-800 ${
            sidebarCollapsed ? "flex flex-col items-center gap-2 p-2" : "space-y-2 p-3"
          }`}
        >
          {sidebarCollapsed ? (
            <>
              <Link
                href="/settings"
                title={`${activeUser.name} (@${activeUser.username}) — ${activeUser.role.toUpperCase()}`}
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
              >
                {activeUser.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
                <span
                  className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                    dataMode === "api" ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
              </Link>
              {dataMode === "api" ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={switchToApiLogin}
                  title="Sign in to API"
                  aria-label="Sign in to API"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
                >
                  <LogIn className="h-4 w-4" />
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 text-[10px] font-semibold">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 ${
                    dataMode === "api"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                      : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      dataMode === "api" ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {dataMode === "api" ? "Live API" : "Offline Demo"}
                </span>
                {dataMode === "api" ? (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    title="Sign out"
                    className="inline-flex items-center gap-1 text-slate-400 transition hover:text-red-600 dark:hover:text-red-400"
                  >
                    <LogOut className="h-3 w-3" />
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={switchToApiLogin}
                    title="Sign in to API"
                    className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <LogIn className="h-3 w-3" />
                    API Login
                  </button>
                )}
              </div>

              <Link
                href="/settings"
                className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 transition hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                  {activeUser.name
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {activeUser.name}
                  </p>
                  <p className="truncate text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                    <span className="font-mono">@{activeUser.username}</span> •{" "}
                    <span className="uppercase">{activeUser.role}</span>
                  </p>
                </div>
              </Link>
            </>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl dark:bg-slate-900">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <Image
                  src="/gunode.png"
                  alt="Gunode"
                  width={32}
                  height={32}
                  priority
                  className="h-8 w-8 object-contain"
                />
                <span className="text-base font-bold">Gunode</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.filter(
                (item) => !item.requireCanViewUsers || canViewUsers
              ).map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileNavOpen(false)}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                      active
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md lg:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/80">
                <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <label htmlFor="site-switcher" className="sr-only">
                  Site Context
                </label>
                <select
                  id="site-switcher"
                  value={selectedSiteId}
                  onChange={(e) => setSelectedSiteId(e.target.value)}
                  className="bg-transparent pr-1 text-xs font-semibold text-slate-800 focus:outline-none sm:text-sm dark:text-slate-100"
                >
                  <option value="all" className="dark:bg-slate-900">
                    All Sites ({sites.length})
                  </option>
                  {sites.map((site) => (
                    <option
                      key={site.id}
                      value={site.id}
                      className="dark:bg-slate-900"
                    >
                      {site.name}
                    </option>
                  ))}
                </select>
              </div>
              <Link
                href={
                  selectedSiteId === "all"
                    ? "/sites"
                    : `/sites?site=${selectedSiteId}`
                }
                className="hidden rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-indigo-400"
              >
                Site Details
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative hidden w-64 md:block lg:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() =>
                  window.setTimeout(() => setSearchFocused(false), 180)
                }
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search device or IP..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-900"
              />
              {searchFocused && quickSearchResults.length > 0 && (
                <div className="absolute right-0 left-0 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  {quickSearchResults.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onMouseDown={() => {
                        openDeviceDrawer(d.id, "overview");
                        setGlobalSearch("");
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                          {d.name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {d.primaryIp}
                        </p>
                      </div>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          d.status === "up" ? "bg-emerald-500" : "bg-red-500"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              title={
                theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"
              }
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              aria-label="Toggle color theme"
            >
              {theme === "light" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      <PageTransitionLoader externalLoading={isLoadingApi} />
      <DeviceSlideOver />
      <ToastContainer />
    </div>
  );
}
