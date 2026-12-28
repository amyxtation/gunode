"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  SEED_AUDIT_LOGS,
  SEED_CREDENTIALS,
  SEED_DEVICES,
  SEED_IP_ADDRESSES,
  SEED_LIBRENMS,
  SEED_LIBRENMS_ALERTS,
  SEED_SITES,
  SEED_SUBNETS,
  SEED_TELEMETRY,
  SEED_TOPOLOGIES,
  SEED_USERS,
} from "@/data/seed";
import {
  ApiError,
  apiRequest,
  getStoredToken,
  setStoredToken,
} from "@/lib/api";
import { isIpInCidr, parseCidr } from "@/lib/ip-utils";
import type {
  AccessType,
  AuditLog,
  BandwidthType,
  Credential,
  Device,
  DeviceStatus,
  DeviceTelemetry,
  DeviceType,
  GatewayStatus,
  IpAddress,
  IpStatus,
  LibreNmsAlert,
  LibreNmsSettings,
  MonitorMode,
  Site,
  SiteProvider,
  Subnet,
  ToastItem,
  Topology,
  TopologyEdgeRecord,
  TopologyNodeRecord,
  UserAccount,
  UserRole,
  WhatsAppProvider,
} from "@/types/network";

const STORAGE_KEY = "gunode_state_v1";
const THEME_KEY = "gunode_theme_v1";
const MODE_KEY = "gunode_data_mode_v1";

type DataMode = "api" | "demo";

interface PersistedState {
  sites: Site[];
  subnets: Subnet[];
  devices: Device[];
  ipAddresses: IpAddress[];
  credentials: Credential[];
  topologies: Topology[];
  auditLogs: AuditLog[];
  users: UserAccount[];
  librenms: LibreNmsSettings;
  telemetry: DeviceTelemetry[];
  libreNmsAlerts: LibreNmsAlert[];
  activeUserId: string;
}

interface SlideOverState {
  deviceId: string | null;
  initialTab: "overview" | "credentials";
}

// Raw Laravel JSON shapes for clean mapping
interface RawSiteProvider {
  name?: string | null;
  bandwidth_mbps?: number | string | null;
  bandwidth_type?: BandwidthType | null;
  gateway_ip?: string | null;
  gateway_status?: GatewayStatus | null;
  latency_ms?: number | string | null;
  public_ip?: string | null;
}

interface RawSite {
  id: number | string;
  name: string;
  code: string;
  address?: string | null;
  description?: string | null;
  network_provider?: string | null;
  bandwidth_mbps?: number | string | null;
  bandwidth_type?: Site["bandwidthType"] | null;
  gateway_ip?: string | null;
  gateway_status?: Site["gatewayStatus"] | null;
  public_ip?: string | null;
  providers_json?: RawSiteProvider[] | null;
  uplink_status?: Site["uplinkStatus"];
  uplink_label?: string | null;
  latency_ms?: number | string | null;
}

interface RawSubnet {
  id: number | string;
  site_id: number | string;
  name: string;
  vlan_id?: number | null;
  cidr: string;
  gateway?: string | null;
  dns_servers?: string | null;
  description?: string | null;
}

interface RawTelemetry {
  device_id: number | string;
  os?: string | null;
  snmp_status?: "ok" | "timeout" | "unmapped";
  ping_ms?: number | string | null;
  cpu_percent?: number;
  mem_percent?: number;
  ports_up?: number;
  ports_total?: number;
  traffic_in_mbps?: number | string;
  traffic_out_mbps?: number | string;
}

interface RawDevice {
  id: number | string;
  site_id: number | string;
  name: string;
  type: DeviceType;
  vendor?: string | null;
  model?: string | null;
  serial_number?: string | null;
  primary_ip?: string | null;
  monitor_mode?: MonitorMode | null;
  snmp_port?: number | null;
  tcp_port?: number | null;
  has_custom_snmp_community?: boolean;
  consecutive_failures?: number | null;
  librenms_device_id?: number | null;
  status: DeviceStatus;
  last_polled_at?: string | null;
  uptime_text?: string | null;
  notes?: string | null;
  latest_telemetry?: RawTelemetry | null;
}

interface RawIpAddress {
  id: number | string;
  subnet_id: number | string;
  device_id?: number | string | null;
  ip_address: string;
  status: IpStatus;
  label?: string | null;
  updated_at?: string | null;
}

interface RawCredential {
  id: number | string;
  device_id: number | string;
  access_type: AccessType;
  port?: number | null;
  username: string;
  notes?: string | null;
  updated_at?: string | null;
}

interface RawTopology {
  id: number | string;
  site_id?: number | string | null;
  name: string;
  description?: string | null;
  nodes_json?: Array<{
    id: string;
    device_id?: number | string;
    deviceId?: string;
    position: { x: number; y: number };
  }>;
  edges_json?: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    source_handle?: string | null;
    target_handle?: string | null;
    sourceInterface?: string | null;
    targetInterface?: string | null;
    source_interface?: string | null;
    target_interface?: string | null;
    waypoints?: Array<{ x: number; y: number }> | null;
    label?: string;
    linkType?: TopologyEdgeRecord["linkType"];
    link_type?: TopologyEdgeRecord["linkType"];
  }>;
  updated_at?: string | null;
}

interface RawAlert {
  id: number | string;
  device_id: number | string;
  severity: "critical" | "warning";
  rule: string;
  message: string;
  triggered_at: string;
  acknowledged: boolean;
}

interface RawUser {
  id: number | string;
  name: string;
  username: string;
  email?: string | null;
  role: UserRole;
  updated_at?: string | null;
}

interface RawAuditLog {
  id: number | string;
  user_id?: number | string | null;
  user?: { name: string; role: UserRole } | null;
  action: AuditLog["action"];
  target_type: AuditLog["targetType"];
  target_name?: string | null;
  target_id?: number | string | null;
  ip_address: string;
  created_at: string;
}

function stripHostCidr(ip?: string | null): string {
  if (!ip) return "";
  return ip.split("/")[0];
}

function mapSite(r: RawSite): Site {
  const mappedProviders: SiteProvider[] = Array.isArray(r.providers_json)
    ? r.providers_json.map((p) => ({
        name: p.name?.trim() ?? "",
        bandwidthMbps:
          p.bandwidth_mbps !== null &&
          p.bandwidth_mbps !== undefined &&
          p.bandwidth_mbps !== ""
            ? Number(p.bandwidth_mbps)
            : undefined,
        bandwidthType: p.bandwidth_type ?? "Dedicated",
        gatewayIp: stripHostCidr(p.gateway_ip) || undefined,
        gatewayStatus: p.gateway_status ?? "unknown",
        latencyMs:
          p.latency_ms !== null &&
          p.latency_ms !== undefined &&
          p.latency_ms !== ""
            ? Number(p.latency_ms)
            : null,
        publicIp: p.public_ip?.trim() || undefined,
      }))
    : [];

  const flatProvider = r.network_provider ?? r.uplink_label ?? undefined;
  const flatPublicIp = r.public_ip?.trim() || undefined;
  const flatGatewayIp = stripHostCidr(r.gateway_ip) || undefined;
  const flatBwMbps =
    r.bandwidth_mbps !== null && r.bandwidth_mbps !== undefined
      ? Number(r.bandwidth_mbps)
      : undefined;
  const flatLatency =
    r.latency_ms !== null && r.latency_ms !== undefined
      ? Number(r.latency_ms)
      : undefined;

  const providers: SiteProvider[] =
    mappedProviders.length > 0
      ? mappedProviders
      : flatProvider ||
          flatBwMbps !== undefined ||
          flatGatewayIp ||
          flatPublicIp
        ? [
            {
              name: flatProvider ?? "",
              bandwidthMbps: flatBwMbps,
              bandwidthType: r.bandwidth_type ?? "Dedicated",
              gatewayIp: flatGatewayIp,
              gatewayStatus: r.gateway_status ?? "unknown",
              latencyMs: flatLatency ?? null,
              publicIp: flatPublicIp,
            },
          ]
        : [];

  const primary = providers[0];
  const providerName = primary?.name || flatProvider;

  return {
    id: String(r.id),
    name: r.name,
    code: r.code,
    address: r.address ?? undefined,
    description: r.description ?? undefined,
    networkProvider: providerName,
    bandwidthMbps: primary?.bandwidthMbps ?? flatBwMbps,
    bandwidthType: primary?.bandwidthType ?? r.bandwidth_type ?? undefined,
    gatewayIp: primary?.gatewayIp ?? flatGatewayIp,
    gatewayStatus: primary?.gatewayStatus ?? r.gateway_status ?? "unknown",
    publicIp: primary?.publicIp ?? flatPublicIp,
    providers,
    uplinkStatus: r.uplink_status ?? "online",
    uplinkLabel: providerName ?? "Direct Uplink",
    latencyMs:
      primary?.latencyMs !== null && primary?.latencyMs !== undefined
        ? primary.latencyMs
        : flatLatency,
  };
}

function mapSubnet(r: RawSubnet): Subnet {
  return {
    id: String(r.id),
    siteId: String(r.site_id),
    name: r.name,
    vlanId: r.vlan_id ?? null,
    cidr: r.cidr,
    gateway: stripHostCidr(r.gateway),
    dnsServers: r.dns_servers ?? undefined,
    description: r.description ?? undefined,
  };
}

function mapDevice(r: RawDevice): Device {
  return {
    id: String(r.id),
    siteId: String(r.site_id),
    name: r.name,
    type: r.type,
    vendor: r.vendor ?? undefined,
    model: r.model ?? undefined,
    serialNumber: r.serial_number ?? undefined,
    primaryIp: stripHostCidr(r.primary_ip),
    monitorMode: r.monitor_mode ?? "icmp",
    snmpPort: r.snmp_port ?? 161,
    tcpPort: r.tcp_port ?? null,
    hasCustomSnmpCommunity: Boolean(r.has_custom_snmp_community),
    consecutiveFailures: r.consecutive_failures ?? 0,
    librenmsDeviceId: r.librenms_device_id ?? null,
    status: r.status,
    lastPolledAt: r.last_polled_at ?? new Date().toISOString(),
    uptimeText: r.uptime_text ?? undefined,
    notes: r.notes ?? undefined,
  };
}

function mapTelemetry(r: RawTelemetry): DeviceTelemetry {
  return {
    deviceId: String(r.device_id),
    os: r.os ?? "Linux / SNMP",
    snmpStatus: r.snmp_status ?? "ok",
    pingMs:
      r.ping_ms !== null && r.ping_ms !== undefined ? Number(r.ping_ms) : null,
    cpuPercent: Number(r.cpu_percent ?? 0),
    memPercent: Number(r.mem_percent ?? 0),
    portsUp: Number(r.ports_up ?? 0),
    portsTotal: Number(r.ports_total ?? 0),
    trafficInMbps: Number(r.traffic_in_mbps ?? 0),
    trafficOutMbps: Number(r.traffic_out_mbps ?? 0),
  };
}

function mapIpAddress(r: RawIpAddress): IpAddress {
  return {
    id: String(r.id),
    subnetId: String(r.subnet_id),
    deviceId:
      r.device_id !== null && r.device_id !== undefined
        ? String(r.device_id)
        : null,
    ipAddress: stripHostCidr(r.ip_address),
    status: r.status,
    label: r.label ?? undefined,
    updatedAt: r.updated_at ?? new Date().toISOString(),
  };
}

function mapCredential(r: RawCredential): Credential {
  return {
    id: String(r.id),
    deviceId: String(r.device_id),
    accessType: r.access_type,
    port: r.port ?? null,
    username: r.username,
    secretValue: "", // Never delivered until explicit /reveal API call
    notes: r.notes ?? undefined,
    updatedAt: r.updated_at ?? new Date().toISOString(),
  };
}

function mapTopology(r: RawTopology): Topology {
  return {
    id: String(r.id),
    siteId:
      r.site_id !== null && r.site_id !== undefined ? String(r.site_id) : null,
    name: r.name,
    description: r.description ?? undefined,
    nodes: (r.nodes_json ?? []).map((n) => ({
      id: n.id,
      deviceId: String(n.device_id ?? n.deviceId ?? ""),
      position: n.position ?? { x: 100, y: 100 },
    })),
    edges: (r.edges_json ?? []).map((e) => {
      const legacyParts =
        typeof e.label === "string" && /→|->/.test(e.label)
          ? e.label.split(/\s*(?:→|->)\s*/, 2)
          : null;
      const sourceInterface =
        e.sourceInterface ??
        e.source_interface ??
        legacyParts?.[0]?.trim() ??
        undefined;
      const targetInterface =
        e.targetInterface ??
        e.target_interface ??
        legacyParts?.[1]?.trim() ??
        undefined;

      return {
        id: String(e.id),
        source: String(e.source),
        target: String(e.target),
        sourceHandle: e.sourceHandle ?? e.source_handle ?? null,
        targetHandle: e.targetHandle ?? e.target_handle ?? null,
        sourceInterface: sourceInterface || undefined,
        targetInterface: targetInterface || undefined,
        waypoints: Array.isArray(e.waypoints)
          ? e.waypoints
              .filter(
                (w): w is { x: number; y: number } =>
                  w !== null &&
                  typeof w === "object" &&
                  typeof w.x === "number" &&
                  typeof w.y === "number"
              )
              .map((w) => ({ x: Math.round(w.x), y: Math.round(w.y) }))
          : undefined,
        label: e.label ?? undefined,
        linkType: e.linkType ?? e.link_type ?? "copper",
      };
    }),
    updatedAt: r.updated_at ?? new Date().toISOString(),
  };
}

function mapAlert(r: RawAlert): LibreNmsAlert {
  return {
    id: String(r.id),
    deviceId: String(r.device_id),
    severity: r.severity,
    rule: r.rule,
    message: r.message,
    triggeredAt: r.triggered_at,
    acknowledged: Boolean(r.acknowledged),
  };
}

function mapUser(r: RawUser): UserAccount {
  return {
    id: String(r.id),
    name: r.name,
    username: r.username,
    email: r.email ?? undefined,
    role: r.role,
    lastActiveAt: r.updated_at ?? new Date().toISOString(),
  };
}

function mapAuditLog(r: RawAuditLog): AuditLog {
  return {
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : "system",
    userName: r.user?.name ?? "System",
    userRole: r.user?.role ?? "admin",
    action: r.action,
    targetType: r.target_type,
    targetName: r.target_name ?? `#${r.target_id ?? ""}`,
    ipAddress: stripHostCidr(r.ip_address),
    createdAt: r.created_at,
  };
}

interface GunodeContextValue {
  hydrated: boolean;
  dataMode: DataMode;
  isAuthenticated: boolean;
  isLoadingApi: boolean;
  loginWithApi: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  enterOfflineDemoMode: () => void;
  switchToApiLogin: () => void;
  refreshFromApi: () => Promise<void>;

  theme: "light" | "dark";
  toggleTheme: () => void;

  sites: Site[];
  selectedSiteId: string;
  setSelectedSiteId: (id: string) => void;

  subnets: Subnet[];
  devices: Device[];
  ipAddresses: IpAddress[];
  credentials: Credential[];
  topologies: Topology[];
  auditLogs: AuditLog[];
  users: UserAccount[];
  librenms: LibreNmsSettings;
  telemetry: DeviceTelemetry[];
  libreNmsAlerts: LibreNmsAlert[];

  activeUser: UserAccount;
  setActiveUserId: (id: string) => void;
  canEdit: boolean;
  canRevealPassword: boolean;
  isAdmin: boolean;
  canViewUsers: boolean;
  canCreateUsers: boolean;
  canManageUsers: boolean;

  slideOver: SlideOverState;
  openDeviceDrawer: (
    deviceId: string,
    initialTab?: "overview" | "credentials"
  ) => void;
  closeDeviceDrawer: () => void;

  globalSearch: string;
  setGlobalSearch: (value: string) => void;

  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;

  // Site CRUD
  addSite: (
    input: Omit<Site, "id">
  ) => Promise<{ ok: boolean; site?: Site; error?: string }>;
  updateSite: (
    id: string,
    patch: Partial<Omit<Site, "id">>
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteSite: (id: string) => Promise<{ ok: boolean; error?: string }>;
  pingSiteGateway: (
    gatewayIp: string,
    siteId?: string,
    providerIndex?: number
  ) => Promise<{
    ok: boolean;
    status: Site["gatewayStatus"];
    latencyMs: number | null;
    protocol: string;
    error?: string;
  }>;

  // Device CRUD
  addDevice: (
    input: Omit<Device, "id" | "lastPolledAt" | "uptimeText"> & {
      snmpCommunity?: string;
    }
  ) => Promise<Device | null>;
  updateDevice: (
    id: string,
    patch: Partial<Device> & {
      snmpCommunity?: string;
      clearSnmpCommunity?: boolean;
    }
  ) => Promise<void>;
  deleteDevice: (id: string) => Promise<boolean>;

  // Subnet & IPAM
  addSubnet: (
    input: Omit<Subnet, "id">
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteSubnet: (id: string) => Promise<void>;
  allocateIp: (input: {
    subnetId: string;
    ipAddress: string;
    deviceId: string | null;
    status: IpStatus;
    label?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  releaseIp: (ipRecordId: string) => Promise<void>;

  // Credentials + Audit
  addCredential: (input: {
    deviceId: string;
    accessType: AccessType;
    port?: number | null;
    username: string;
    secretValue: string;
    notes?: string;
  }) => Promise<Credential | null>;
  deleteCredential: (id: string) => Promise<void>;
  revealCredential: (
    id: string
  ) => Promise<{ ok: boolean; secret?: string; error?: string }>;
  copyCredential: (id: string) => Promise<boolean>;

  // Topologies
  createTopology: (input: {
    name: string;
    siteId: string | null;
    description?: string;
  }) => Promise<Topology | null>;
  saveTopologyLayout: (
    id: string,
    nodes: TopologyNodeRecord[],
    edges: TopologyEdgeRecord[]
  ) => Promise<boolean>;
  deleteTopology: (id: string) => Promise<void>;

  // Native Monitoring Engine & Alert Notifications
  updateLibreNmsSettings: (patch: {
    syncIntervalMinutes?: 1 | 2 | 5;
    defaultSnmpCommunity?: string;
    defaultSnmpPort?: number;
    pingTimeoutMs?: number;
    downThresholdCount?: number;
    latencyWarnMs?: number;
    cpuWarnPercent?: number;
    cpuCritPercent?: number;
    memWarnPercent?: number;
    memCritPercent?: number;
    retentionDays?: number;
    notifyEmailEnabled?: boolean;
    smtpHost?: string;
    smtpPort?: number;
    smtpEncryption?: "tls" | "ssl" | "none";
    smtpUsername?: string;
    smtpPassword?: string;
    smtpFromAddress?: string;
    smtpFromName?: string;
    alertEmailRecipients?: string;
    notifyWhatsappEnabled?: boolean;
    whatsappProvider?: WhatsAppProvider;
    whatsappApiUrl?: string;
    whatsappApiToken?: string;
    whatsappTargets?: string;
    whatsappSession?: string;
    notifyOnRecovery?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  triggerLibreNmsSync: (options?: { silent?: boolean }) => Promise<void>;
  pollSingleDevice: (deviceId: string) => Promise<{
    ok: boolean;
    message: string;
  }>;
  testEmailNotification: (recipient?: string) => Promise<{
    ok: boolean;
    message: string;
  }>;
  testWhatsAppNotification: (target?: string) => Promise<{
    ok: boolean;
    message: string;
  }>;
  isSyncingLibreNms: boolean;
  acknowledgeLibreNmsAlert: (alertId: string) => Promise<void>;
  linkDeviceLibreNmsId: (
    deviceId: string,
    librenmsDeviceId: number
  ) => Promise<void>;
  addUser: (input: {
    name: string;
    username: string;
    email?: string;
    role: UserRole;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateUser: (
    id: string,
    patch: {
      name?: string;
      username?: string;
      email?: string | null;
      role?: UserRole;
      password?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteUser: (id: string) => Promise<{ ok: boolean; error?: string }>;
  updateUserRole: (id: string, role: UserRole) => Promise<void>;
  resetDemoData: () => void;
}

const GunodeContext = createContext<GunodeContextValue | null>(null);

function makeEmptyState(): PersistedState {
  return {
    sites: [],
    subnets: [],
    devices: [],
    ipAddresses: [],
    credentials: [],
    topologies: [],
    auditLogs: [],
    users: [],
    librenms: {
      baseUrl: "http://10.10.10.5/api/v0",
      apiTokenMasked: "••••••••••••••••",
      syncIntervalMinutes: 2,
      connected: false,
      lastSyncAt: "",
    },
    telemetry: [],
    libreNmsAlerts: [],
    activeUserId: "",
  };
}

function makeInitialState(): PersistedState {
  return {
    sites: SEED_SITES,
    subnets: SEED_SUBNETS,
    devices: SEED_DEVICES,
    ipAddresses: SEED_IP_ADDRESSES,
    credentials: SEED_CREDENTIALS,
    topologies: SEED_TOPOLOGIES,
    auditLogs: SEED_AUDIT_LOGS,
    users: SEED_USERS,
    librenms: SEED_LIBRENMS,
    telemetry: SEED_TELEMETRY,
    libreNmsAlerts: SEED_LIBRENMS_ALERTS,
    activeUserId: SEED_USERS[0].id,
  };
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function GunodeProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [dataMode, setDataMode] = useState<DataMode>("api");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingApi, setIsLoadingApi] = useState(false);
  const [apiActiveUser, setApiActiveUser] = useState<UserAccount | null>(null);

  const [state, setState] = useState<PersistedState>(makeEmptyState);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [selectedSiteId, setSelectedSiteId] = useState<string>("all");
  const [globalSearch, setGlobalSearch] = useState<string>("");
  const [slideOver, setSlideOver] = useState<SlideOverState>({
    deviceId: null,
    initialTab: "overview",
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [isSyncingLibreNms, setIsSyncingLibreNms] = useState(false);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = uid("toast");
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchAllFromApi = useCallback(async (userOverride?: UserAccount) => {
    setIsLoadingApi(true);
    try {
      const me =
        userOverride ??
        mapUser(await apiRequest<RawUser>("/me"));

      setApiActiveUser(me);
      setIsAuthenticated(true);

      const [
        sitesRes,
        subnetsRes,
        devicesRes,
        ipsRes,
        credsRes,
        toposRes,
        monRes,
      ] = await Promise.all([
        apiRequest<{ data: RawSite[] }>("/sites"),
        apiRequest<{ data: RawSubnet[] }>("/subnets"),
        apiRequest<{ data: RawDevice[] }>("/devices"),
        apiRequest<{ data: RawIpAddress[] }>("/ip-addresses"),
        apiRequest<{ data: RawCredential[] }>("/credentials"),
        apiRequest<{ data: RawTopology[] }>("/topologies"),
        apiRequest<{
          settings: Record<string, unknown>;
          devices: RawDevice[];
          alerts: RawAlert[];
        }>("/monitoring/overview"),
      ]);

      let usersList: UserAccount[] = [];
      let auditList: AuditLog[] = [];

      // Admin & Operator may view users; Viewer has NO access to users (403)
      if (me.role === "admin" || me.role === "operator") {
        const usersRes = await apiRequest<{ data: RawUser[] }>("/users").catch(
          () => ({ data: [] as RawUser[] })
        );
        usersList = usersRes.data.map(mapUser);
      }

      if (me.role === "admin") {
        const auditRes = await apiRequest<{ data: RawAuditLog[] }>(
          "/audit-logs"
        ).catch(() => ({ data: [] as RawAuditLog[] }));
        auditList = auditRes.data.map(mapAuditLog);
      }

      const telemetryList: DeviceTelemetry[] = monRes.devices
        .map((d) => d.latest_telemetry)
        .filter((t): t is RawTelemetry => Boolean(t))
        .map(mapTelemetry);

      setState((prev) => ({
        ...prev,
        sites: sitesRes.data.map(mapSite),
        subnets: subnetsRes.data.map(mapSubnet),
        devices: devicesRes.data.map(mapDevice),
        ipAddresses: ipsRes.data.map(mapIpAddress),
        credentials: credsRes.data.map(mapCredential),
        topologies: toposRes.data.map(mapTopology),
        telemetry: telemetryList,
        libreNmsAlerts: monRes.alerts.map(mapAlert),
        users: usersList,
        auditLogs: auditList,
        activeUserId: me.id,
        librenms: {
          ...prev.librenms,
          baseUrl: "Gunode Native Engine",
          apiTokenMasked: String(
            monRes.settings?.default_snmp_community_masked ?? "public (default)"
          ),
          syncIntervalMinutes:
            monRes.settings?.sync_interval_minutes === 1 ||
            monRes.settings?.sync_interval_minutes === 5
              ? (monRes.settings.sync_interval_minutes as 1 | 5)
              : 2,
          connected: true,
          lastSyncAt:
            typeof monRes.settings?.last_sync_at === "string"
              ? monRes.settings.last_sync_at
              : "",
          lastSyncOk:
            typeof monRes.settings?.last_sync_ok === "boolean"
              ? monRes.settings.last_sync_ok
              : null,
          lastSyncMessage:
            typeof monRes.settings?.last_sync_message === "string"
              ? monRes.settings.last_sync_message
              : null,
          defaultSnmpPort: Number(monRes.settings?.default_snmp_port ?? 161),
          defaultSnmpCommunityConfigured: Boolean(
            monRes.settings?.default_snmp_community_configured
          ),
          defaultSnmpCommunityMasked: String(
            monRes.settings?.default_snmp_community_masked ?? "public (default)"
          ),
          pingTimeoutMs: Number(monRes.settings?.ping_timeout_ms ?? 1500),
          downThresholdCount: Number(
            monRes.settings?.down_threshold_count ?? 2
          ),
          latencyWarnMs: Number(monRes.settings?.latency_warn_ms ?? 100),
          cpuWarnPercent: Number(monRes.settings?.cpu_warn_percent ?? 80),
          cpuCritPercent: Number(monRes.settings?.cpu_crit_percent ?? 95),
          memWarnPercent: Number(monRes.settings?.mem_warn_percent ?? 80),
          memCritPercent: Number(monRes.settings?.mem_crit_percent ?? 95),
          retentionDays: Number(monRes.settings?.retention_days ?? 30),
          notifyEmailEnabled: Boolean(monRes.settings?.notify_email_enabled),
          smtpHost: String(monRes.settings?.smtp_host ?? ""),
          smtpPort: Number(monRes.settings?.smtp_port ?? 587),
          smtpEncryption:
            monRes.settings?.smtp_encryption === "ssl" ||
            monRes.settings?.smtp_encryption === "none"
              ? (monRes.settings.smtp_encryption as "ssl" | "none")
              : "tls",
          smtpUsername: String(monRes.settings?.smtp_username ?? ""),
          smtpPasswordConfigured: Boolean(
            monRes.settings?.smtp_password_configured
          ),
          smtpPasswordMasked: String(
            monRes.settings?.smtp_password_masked ?? "Not configured"
          ),
          smtpFromAddress: String(monRes.settings?.smtp_from_address ?? ""),
          smtpFromName: String(
            monRes.settings?.smtp_from_name ?? "Gunode Alerts"
          ),
          alertEmailRecipients: String(
            monRes.settings?.alert_email_recipients ?? ""
          ),
          notifyWhatsappEnabled: Boolean(
            monRes.settings?.notify_whatsapp_enabled
          ),
          whatsappProvider: (monRes.settings?.whatsapp_provider as WhatsAppProvider) ?? "fonnte",
          whatsappApiUrl: String(monRes.settings?.whatsapp_api_url ?? ""),
          whatsappTokenConfigured: Boolean(
            monRes.settings?.whatsapp_token_configured
          ),
          whatsappTokenMasked: String(
            monRes.settings?.whatsapp_token_masked ?? "Not configured"
          ),
          whatsappTargets: String(monRes.settings?.whatsapp_targets ?? ""),
          whatsappSession: String(monRes.settings?.whatsapp_session ?? ""),
          notifyOnRecovery:
            monRes.settings?.notify_on_recovery !== undefined
              ? Boolean(monRes.settings.notify_on_recovery)
              : true,
        },
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setIsAuthenticated(false);
        setApiActiveUser(null);
      }
      throw err;
    } finally {
      setIsLoadingApi(false);
    }
  }, []);

  // Hydrate theme, mode, and existing Sanctum session on mount
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;

      const savedTheme = window.localStorage.getItem(THEME_KEY);
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
      }

      const savedMode = window.localStorage.getItem(MODE_KEY);
      const token = getStoredToken();

      if (savedMode === "demo") {
        try {
          const raw = window.localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<PersistedState>;
            setState((prev) => ({
              ...prev,
              ...parsed,
              sites: Array.isArray(parsed.sites) ? parsed.sites : prev.sites,
              users: parsed.users?.length ? parsed.users : prev.users,
              telemetry: parsed.telemetry?.length
                ? parsed.telemetry
                : prev.telemetry,
              libreNmsAlerts: Array.isArray(parsed.libreNmsAlerts)
                ? parsed.libreNmsAlerts
                : prev.libreNmsAlerts,
            }));
          }
        } catch {
          // Keep seed state
        }
        setDataMode("demo");
        setIsAuthenticated(true);
        setHydrated(true);
        return;
      }

      setDataMode("api");
      if (token) {
        fetchAllFromApi()
          .catch(() => {
            setIsAuthenticated(false);
          })
          .finally(() => {
            if (active) setHydrated(true);
          });
      } else {
        setIsAuthenticated(false);
        setHydrated(true);
      }
    });

    return () => {
      active = false;
    };
  }, [fetchAllFromApi]);

  // Persist local demo state only in demo mode
  useEffect(() => {
    if (!hydrated || dataMode !== "demo") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state, hydrated, dataMode]);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    if (hydrated) {
      window.localStorage.setItem(THEME_KEY, theme);
    }
  }, [theme, hydrated]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  }, []);

  const loginWithApi = useCallback(
    async (
      username: string,
      password: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await apiRequest<{
          token: string;
          user: RawUser;
        }>("/login", {
          method: "POST",
          body: { username, password, device_name: "gunode-nextjs" },
          token: null,
        });

        setStoredToken(res.token);
        window.localStorage.setItem(MODE_KEY, "api");
        setDataMode("api");

        const mappedUser = mapUser(res.user);
        await fetchAllFromApi(mappedUser);

        pushToast({
          title: `Welcome, ${mappedUser.name}`,
          description: `Signed in as @${mappedUser.username} (${mappedUser.role.toUpperCase()}).`,
          variant: "success",
        });
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Unable to connect to API server.";
        return { ok: false, error: msg };
      }
    },
    [fetchAllFromApi, pushToast]
  );

  const logout = useCallback(async () => {
    if (dataMode === "api" && getStoredToken()) {
      await apiRequest("/logout", { method: "POST" }).catch(() => null);
    }
    setStoredToken(null);
    window.localStorage.setItem(MODE_KEY, "api");
    setDataMode("api");
    setIsAuthenticated(false);
    setApiActiveUser(null);
    setSlideOver({ deviceId: null, initialTab: "overview" });
    pushToast({
      title: "Signed out",
      description: "Your session has ended.",
      variant: "info",
    });
  }, [dataMode, pushToast]);

  const enterOfflineDemoMode = useCallback(() => {
    window.localStorage.setItem(MODE_KEY, "demo");
    setDataMode("demo");
    setState(makeInitialState());
    setIsAuthenticated(true);
    pushToast({
      title: "Offline Demo active",
      description: "Data is stored locally in your browser.",
      variant: "info",
    });
  }, [pushToast]);

  const switchToApiLogin = useCallback(() => {
    window.localStorage.setItem(MODE_KEY, "api");
    setStoredToken(null);
    setDataMode("api");
    setIsAuthenticated(false);
    setApiActiveUser(null);
  }, []);

  const refreshFromApi = useCallback(async () => {
    if (dataMode !== "api") return;
    await fetchAllFromApi();
  }, [dataMode, fetchAllFromApi]);

  const activeUser = useMemo(() => {
    if (dataMode === "api" && apiActiveUser) return apiActiveUser;
    return (
      state.users.find((u) => u.id === state.activeUserId) ??
      state.users[0] ??
      SEED_USERS[0]
    );
  }, [dataMode, apiActiveUser, state.users, state.activeUserId]);

  const isAdmin = activeUser.role === "admin";
  const canEdit = activeUser.role === "admin" || activeUser.role === "operator";
  const canRevealPassword =
    activeUser.role === "admin" || activeUser.role === "operator";
  const canViewUsers =
    activeUser.role === "admin" || activeUser.role === "operator";
  const canCreateUsers =
    activeUser.role === "admin" || activeUser.role === "operator";
  const canManageUsers = activeUser.role === "admin";

  const appendAudit = useCallback(
    (
      action: AuditLog["action"],
      targetType: AuditLog["targetType"],
      targetName: string
    ) => {
      const entry: AuditLog = {
        id: uid("log"),
        userId: activeUser.id,
        userName: activeUser.name,
        userRole: activeUser.role,
        action,
        targetType,
        targetName,
        ipAddress: "10.10.10.74",
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs].slice(0, 200),
      }));
    },
    [activeUser]
  );

  const openDeviceDrawer = useCallback(
    (deviceId: string, initialTab: "overview" | "credentials" = "overview") => {
      setSlideOver({ deviceId, initialTab });
    },
    []
  );

  const closeDeviceDrawer = useCallback(() => {
    setSlideOver((prev) => ({ ...prev, deviceId: null }));
  }, []);

  // ===========================================================================
  // Site CRUD
  // ===========================================================================
  const addSite = useCallback(
    async (
      input: Omit<Site, "id">
    ): Promise<{ ok: boolean; site?: Site; error?: string }> => {
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ data: RawSite }>("/sites", {
            method: "POST",
            body: {
              name: input.name,
              code: input.code.trim().toUpperCase(),
              address: input.address || null,
              description: input.description || null,
              network_provider: input.networkProvider || null,
              bandwidth_mbps: input.bandwidthMbps ?? null,
              bandwidth_type: input.bandwidthType || null,
              gateway_ip: input.gatewayIp || null,
              gateway_status: input.gatewayStatus || "unknown",
              public_ip: input.publicIp || null,
              ...(input.providers
                ? {
                    providers: input.providers.map((p) => ({
                      name: p.name || null,
                      bandwidth_mbps: p.bandwidthMbps ?? null,
                      bandwidth_type: p.bandwidthType || "Dedicated",
                      gateway_ip: p.gatewayIp || null,
                      gateway_status: p.gatewayStatus || "unknown",
                      latency_ms: p.latencyMs ?? null,
                      public_ip: p.publicIp || null,
                    })),
                  }
                : {}),
              uplink_status: input.uplinkStatus,
              uplink_label: input.networkProvider || input.uplinkLabel || null,
              latency_ms: input.latencyMs ?? null,
            },
          });
          const created = mapSite(res.data);
          await fetchAllFromApi();
          pushToast({
            title: "Site created",
            description: `${created.name} (${created.code}) saved.`,
            variant: "success",
          });
          return { ok: true, site: created };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to create site.",
          };
        }
      }

      const normalizedCode = input.code.trim().toUpperCase();
      if (!input.name.trim() || !normalizedCode) {
        return { ok: false, error: "Site name and code are required." };
      }
      if (state.sites.some((s) => s.code.toUpperCase() === normalizedCode)) {
        return {
          ok: false,
          error: `Site code "${normalizedCode}" already exists.`,
        };
      }
      const created: Site = {
        ...input,
        id: uid("site"),
        name: input.name.trim(),
        code: normalizedCode,
        address: input.address?.trim() || undefined,
        description: input.description?.trim() || undefined,
        uplinkLabel: input.uplinkLabel.trim() || "Direct Uplink",
      };
      setState((prev) => ({ ...prev, sites: [...prev.sites, created] }));
      appendAudit("create_site", "Site", `${created.name} (${created.code})`);
      pushToast({
        title: "Site created",
        description: `${created.name} (${created.code}) is ready.`,
        variant: "success",
      });
      return { ok: true, site: created };
    },
    [dataMode, fetchAllFromApi, state.sites, appendAudit, pushToast]
  );

  const updateSite = useCallback(
    async (
      id: string,
      patch: Partial<Omit<Site, "id">>
    ): Promise<{ ok: boolean; error?: string }> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/sites/${id}`, {
            method: "PUT",
            body: {
              name: patch.name,
              code: patch.code?.trim().toUpperCase(),
              address: patch.address ?? null,
              description: patch.description ?? null,
              network_provider: patch.networkProvider ?? null,
              bandwidth_mbps: patch.bandwidthMbps ?? null,
              bandwidth_type: patch.bandwidthType ?? null,
              gateway_ip: patch.gatewayIp ?? null,
              gateway_status: patch.gatewayStatus ?? "unknown",
              public_ip: patch.publicIp ?? null,
              ...(patch.providers
                ? {
                    providers: patch.providers.map((p) => ({
                      name: p.name || null,
                      bandwidth_mbps: p.bandwidthMbps ?? null,
                      bandwidth_type: p.bandwidthType || "Dedicated",
                      gateway_ip: p.gatewayIp || null,
                      gateway_status: p.gatewayStatus || "unknown",
                      latency_ms: p.latencyMs ?? null,
                      public_ip: p.publicIp || null,
                    })),
                  }
                : {}),
              uplink_status: patch.uplinkStatus,
              uplink_label: patch.networkProvider ?? patch.uplinkLabel ?? null,
              latency_ms: patch.latencyMs ?? null,
            },
          });
          await fetchAllFromApi();
          pushToast({
            title: "Site updated",
            description: "Changes saved.",
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to update site.",
          };
        }
      }

      const existing = state.sites.find((s) => s.id === id);
      if (!existing) return { ok: false, error: "Site not found." };
      const nextCode = (patch.code ?? existing.code).trim().toUpperCase();
      const nextName = (patch.name ?? existing.name).trim();
      if (
        state.sites.some(
          (s) => s.id !== id && s.code.toUpperCase() === nextCode
        )
      ) {
        return {
          ok: false,
          error: `Site code "${nextCode}" is already in use.`,
        };
      }
      setState((prev) => ({
        ...prev,
        sites: prev.sites.map((s) =>
          s.id === id ? { ...s, ...patch, name: nextName, code: nextCode } : s
        ),
      }));
      appendAudit("update_site", "Site", `${nextName} (${nextCode})`);
      pushToast({
        title: "Site updated",
        description: `${nextName} saved.`,
        variant: "success",
      });
      return { ok: true };
    },
    [dataMode, fetchAllFromApi, state.sites, appendAudit, pushToast]
  );

  const deleteSite = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      if (!isAdmin) {
        pushToast({
          title: "Access denied",
          description: "Only Admins can delete sites.",
          variant: "error",
        });
        return { ok: false, error: "Only Admins can delete sites." };
      }

      if (dataMode === "api") {
        try {
          await apiRequest(`/sites/${id}`, { method: "DELETE" });
          if (selectedSiteId === id) setSelectedSiteId("all");
          await fetchAllFromApi();
          pushToast({
            title: "Site deleted",
            description: "Site and linked resources removed.",
            variant: "info",
          });
          return { ok: true };
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Failed to delete site.";
          pushToast({ title: "Delete failed", description: msg, variant: "error" });
          return { ok: false, error: msg };
        }
      }

      const target = state.sites.find((s) => s.id === id);
      if (!target) return { ok: false, error: "Site not found." };
      const removedDeviceIds = new Set(
        state.devices.filter((d) => d.siteId === id).map((d) => d.id)
      );
      const removedSubnetIds = new Set(
        state.subnets.filter((s) => s.siteId === id).map((s) => s.id)
      );

      setState((prev) => ({
        ...prev,
        sites: prev.sites.filter((s) => s.id !== id),
        subnets: prev.subnets.filter((s) => s.siteId !== id),
        ipAddresses: prev.ipAddresses.filter(
          (ip) => !removedSubnetIds.has(ip.subnetId)
        ),
        devices: prev.devices.filter((d) => d.siteId !== id),
        credentials: prev.credentials.filter(
          (c) => !removedDeviceIds.has(c.deviceId)
        ),
        topologies: prev.topologies.filter((t) => t.siteId !== id),
      }));
      if (selectedSiteId === id) setSelectedSiteId("all");
      if (slideOver.deviceId && removedDeviceIds.has(slideOver.deviceId)) {
        closeDeviceDrawer();
      }
      appendAudit("delete_site", "Site", `${target.name} (${target.code})`);
      pushToast({
        title: "Site deleted",
        description: `${target.name} removed.`,
        variant: "info",
      });
      return { ok: true };
    },
    [
      isAdmin,
      dataMode,
      selectedSiteId,
      fetchAllFromApi,
      state.sites,
      state.devices,
      state.subnets,
      slideOver.deviceId,
      closeDeviceDrawer,
      appendAudit,
      pushToast,
    ]
  );

  const pingSiteGateway = useCallback(
    async (
      gatewayIp: string,
      siteId?: string,
      providerIndex?: number
    ): Promise<{
      ok: boolean;
      status: Site["gatewayStatus"];
      latencyMs: number | null;
      protocol: string;
      error?: string;
    }> => {
      const ip = gatewayIp.trim();
      if (!ip) {
        return {
          ok: false,
          status: "unknown",
          latencyMs: null,
          protocol: "ICMP",
          error: "Enter a valid IPv4 gateway address.",
        };
      }

      if (dataMode === "api") {
        try {
          const res = await apiRequest<{
            gateway_ip: string;
            protocol: string;
            status: "online" | "timeout";
            latency_ms: number | null;
          }>("/sites/ping", {
            method: "POST",
            body: {
              gateway_ip: ip,
              ...(siteId ? { site_id: Number(siteId) } : {}),
              ...(providerIndex !== undefined
                ? { provider_index: providerIndex }
                : {}),
            },
          });
          if (siteId) {
            await fetchAllFromApi();
          }
          return {
            ok: true,
            status: res.status,
            latencyMs: res.latency_ms,
            protocol: res.protocol || "ICMP",
          };
        } catch (err) {
          return {
            ok: false,
            status: "timeout",
            latencyMs: null,
            protocol: "ICMP",
            error: err instanceof Error ? err.message : "Ping failed.",
          };
        }
      }

      await new Promise((r) => setTimeout(r, 450));
      const simulatedLatency = Number((1.2 + Math.random() * 14).toFixed(1));
      if (siteId) {
        const idx = providerIndex ?? 0;
        setState((prev) => ({
          ...prev,
          sites: prev.sites.map((s) => {
            if (s.id !== siteId) return s;
            const nextProviders = (s.providers ?? []).map((p, i) =>
              i === idx
                ? {
                    ...p,
                    gatewayIp: ip,
                    gatewayStatus: "online" as const,
                    latencyMs: simulatedLatency,
                  }
                : p
            );
            return {
              ...s,
              providers: nextProviders.length > 0 ? nextProviders : s.providers,
              ...(idx === 0
                ? {
                    gatewayIp: ip,
                    gatewayStatus: "online" as const,
                    uplinkStatus: "online" as const,
                    latencyMs: simulatedLatency,
                  }
                : {}),
            };
          }),
        }));
      }
      return {
        ok: true,
        status: "online",
        latencyMs: simulatedLatency,
        protocol: "ICMP",
      };
    },
    [dataMode, fetchAllFromApi]
  );

  // ===========================================================================
  // Device CRUD
  // ===========================================================================
  const addDevice = useCallback(
    async (
      input: Omit<Device, "id" | "lastPolledAt" | "uptimeText"> & {
        snmpCommunity?: string;
      }
    ): Promise<Device | null> => {
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ data: RawDevice }>("/devices", {
            method: "POST",
            body: {
              site_id: Number(input.siteId),
              name: input.name,
              type: input.type,
              vendor: input.vendor,
              model: input.model,
              serial_number: input.serialNumber,
              primary_ip: input.primaryIp,
              monitor_mode: input.monitorMode ?? "icmp",
              snmp_community: input.snmpCommunity || undefined,
              snmp_port: input.snmpPort ?? 161,
              tcp_port: input.tcpPort ?? null,
              status: input.status,
              notes: input.notes,
            },
          });
          const created = mapDevice(res.data);
          await fetchAllFromApi();
          pushToast({
            title: "Device added",
            description: `${created.name} saved.`,
            variant: "success",
          });
          return created;
        } catch (err) {
          pushToast({
            title: "Failed to add device",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return null;
        }
      }

      const created: Device = {
        ...input,
        id: uid("dev"),
        lastPolledAt: new Date().toISOString(),
        uptimeText: input.status === "up" ? "0d 00h 01m" : "Down 1m",
      };
      setState((prev) => ({ ...prev, devices: [created, ...prev.devices] }));
      appendAudit("create_device", "Device", `${created.name} (${created.primaryIp})`);
      pushToast({
        title: "Device added",
        description: `${created.name} added to inventory.`,
        variant: "success",
      });
      return created;
    },
    [dataMode, fetchAllFromApi, appendAudit, pushToast]
  );

  const updateDevice = useCallback(
    async (
      id: string,
      patch: Partial<Device> & {
        snmpCommunity?: string;
        clearSnmpCommunity?: boolean;
      }
    ): Promise<void> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/devices/${id}`, {
            method: "PUT",
            body: {
              ...(patch.siteId !== undefined ? { site_id: Number(patch.siteId) } : {}),
              ...(patch.name !== undefined ? { name: patch.name } : {}),
              ...(patch.type !== undefined ? { type: patch.type } : {}),
              ...(patch.vendor !== undefined ? { vendor: patch.vendor } : {}),
              ...(patch.model !== undefined ? { model: patch.model } : {}),
              ...(patch.serialNumber !== undefined ? { serial_number: patch.serialNumber } : {}),
              ...(patch.primaryIp !== undefined ? { primary_ip: patch.primaryIp } : {}),
              ...(patch.monitorMode !== undefined ? { monitor_mode: patch.monitorMode } : {}),
              ...(patch.snmpPort !== undefined ? { snmp_port: patch.snmpPort } : {}),
              ...(patch.tcpPort !== undefined ? { tcp_port: patch.tcpPort } : {}),
              ...(patch.snmpCommunity ? { snmp_community: patch.snmpCommunity } : {}),
              ...(patch.clearSnmpCommunity ? { clear_snmp_community: true } : {}),
              ...(patch.status !== undefined ? { status: patch.status } : {}),
              ...(patch.uptimeText !== undefined ? { uptime_text: patch.uptimeText } : {}),
              ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            },
          });
          await fetchAllFromApi();
          pushToast({
            title: "Device updated",
            description: "Changes saved.",
            variant: "success",
          });
        } catch (err) {
          pushToast({
            title: "Failed to update device",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      let targetName = id;
      setState((prev) => ({
        ...prev,
        devices: prev.devices.map((d) => {
          if (d.id === id) {
            targetName = patch.name ?? d.name;
            return { ...d, ...patch };
          }
          return d;
        }),
      }));
      appendAudit("update_device", "Device", targetName);
      pushToast({
        title: "Device updated",
        description: `${targetName} saved.`,
        variant: "success",
      });
    },
    [dataMode, fetchAllFromApi, appendAudit, pushToast]
  );

  const deleteDevice = useCallback(
    async (id: string): Promise<boolean> => {
      if (!isAdmin) {
        pushToast({
          title: "Access denied",
          description: "Only Admins can delete devices.",
          variant: "error",
        });
        return false;
      }

      if (dataMode === "api") {
        try {
          await apiRequest(`/devices/${id}`, { method: "DELETE" });
          if (slideOver.deviceId === id) closeDeviceDrawer();
          await fetchAllFromApi();
          pushToast({
            title: "Device deleted",
            description: "Device and linked credentials removed.",
            variant: "info",
          });
          return true;
        } catch (err) {
          pushToast({
            title: "Failed to delete device",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return false;
        }
      }

      const target = state.devices.find((d) => d.id === id);
      if (!target) return false;
      setState((prev) => ({
        ...prev,
        devices: prev.devices.filter((d) => d.id !== id),
        credentials: prev.credentials.filter((c) => c.deviceId !== id),
        ipAddresses: prev.ipAddresses.map((ip) =>
          ip.deviceId === id ? { ...ip, deviceId: null } : ip
        ),
      }));
      if (slideOver.deviceId === id) closeDeviceDrawer();
      appendAudit("delete_device", "Device", `${target.name} (${target.primaryIp})`);
      pushToast({
        title: "Device deleted",
        description: `${target.name} removed.`,
        variant: "info",
      });
      return true;
    },
    [
      isAdmin,
      dataMode,
      slideOver.deviceId,
      closeDeviceDrawer,
      fetchAllFromApi,
      state.devices,
      appendAudit,
      pushToast,
    ]
  );

  // ===========================================================================
  // Subnet & IPAM
  // ===========================================================================
  const addSubnet = useCallback(
    async (input: Omit<Subnet, "id">): Promise<{ ok: boolean; error?: string }> => {
      if (dataMode === "api") {
        try {
          await apiRequest("/subnets", {
            method: "POST",
            body: {
              site_id: Number(input.siteId),
              name: input.name,
              vlan_id: input.vlanId,
              cidr: input.cidr,
              gateway: input.gateway || null,
              dns_servers: input.dnsServers,
              description: input.description,
            },
          });
          await fetchAllFromApi();
          pushToast({
            title: "Subnet added",
            description: `${input.name} (${input.cidr}) saved.`,
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to add subnet.",
          };
        }
      }

      const parsed = parseCidr(input.cidr);
      if (!parsed) {
        return {
          ok: false,
          error: "Invalid CIDR format (use /22 to /30).",
        };
      }
      const normalizedCidr = `${parsed.baseIp}/${parsed.prefix}`;
      if (state.subnets.some((s) => s.cidr === normalizedCidr)) {
        return {
          ok: false,
          error: `Subnet ${normalizedCidr} already exists.`,
        };
      }
      const created: Subnet = { ...input, id: uid("sub"), cidr: normalizedCidr };
      setState((prev) => ({ ...prev, subnets: [...prev.subnets, created] }));
      pushToast({
        title: "Subnet added",
        description: `${created.name} (${created.cidr}) is ready.`,
        variant: "success",
      });
      return { ok: true };
    },
    [dataMode, fetchAllFromApi, state.subnets, pushToast]
  );

  const deleteSubnet = useCallback(
    async (id: string): Promise<void> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/subnets/${id}`, { method: "DELETE" });
          await fetchAllFromApi();
          pushToast({
            title: "Subnet deleted",
            description: "Subnet block removed.",
            variant: "info",
          });
        } catch (err) {
          pushToast({
            title: "Failed to delete subnet",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      setState((prev) => ({
        ...prev,
        subnets: prev.subnets.filter((s) => s.id !== id),
        ipAddresses: prev.ipAddresses.filter((ip) => ip.subnetId !== id),
      }));
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  const allocateIp = useCallback(
    async (input: {
      subnetId: string;
      ipAddress: string;
      deviceId: string | null;
      status: IpStatus;
      label?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (dataMode === "api") {
        const existing = state.ipAddresses.find(
          (ip) => ip.ipAddress === input.ipAddress
        );
        try {
          if (existing) {
            await apiRequest(`/ip-addresses/${existing.id}`, {
              method: "PUT",
              body: {
                device_id: input.deviceId ? Number(input.deviceId) : null,
                status: input.status,
                label: input.label ?? null,
              },
            });
          } else {
            await apiRequest("/ip-addresses", {
              method: "POST",
              body: {
                subnet_id: Number(input.subnetId),
                device_id: input.deviceId ? Number(input.deviceId) : null,
                ip_address: input.ipAddress,
                status: input.status,
                label: input.label ?? null,
              },
            });
          }
          await fetchAllFromApi();
          pushToast({
            title: "IP allocation saved",
            description: `${input.ipAddress} marked as ${input.status.toUpperCase()}.`,
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to save IP.",
          };
        }
      }

      const subnet = state.subnets.find((s) => s.id === input.subnetId);
      if (!subnet) return { ok: false, error: "Subnet not found." };
      if (!isIpInCidr(input.ipAddress, subnet.cidr)) {
        return {
          ok: false,
          error: `IP ${input.ipAddress} is outside ${subnet.cidr}.`,
        };
      }
      const existing = state.ipAddresses.find(
        (ip) => ip.ipAddress === input.ipAddress
      );
      const now = new Date().toISOString();
      const device = input.deviceId
        ? state.devices.find((d) => d.id === input.deviceId)
        : null;

      setState((prev) => {
        if (existing) {
          return {
            ...prev,
            ipAddresses: prev.ipAddresses.map((ip) =>
              ip.id === existing.id
                ? {
                    ...ip,
                    deviceId: input.deviceId,
                    status: input.status,
                    label: input.label ?? device?.name ?? ip.label,
                    updatedAt: now,
                  }
                : ip
            ),
          };
        }
        return {
          ...prev,
          ipAddresses: [
            ...prev.ipAddresses,
            {
              id: uid("ip"),
              subnetId: input.subnetId,
              deviceId: input.deviceId,
              ipAddress: input.ipAddress,
              status: input.status,
              label: input.label || device?.name || undefined,
              updatedAt: now,
            },
          ],
        };
      });
      appendAudit("allocate_ip", "IPAddress", `${input.ipAddress} (${input.status})`);
      pushToast({
        title: "IP allocation saved",
        description: `${input.ipAddress} marked as ${input.status.toUpperCase()}.`,
        variant: "success",
      });
      return { ok: true };
    },
    [
      dataMode,
      state.ipAddresses,
      state.subnets,
      state.devices,
      fetchAllFromApi,
      appendAudit,
      pushToast,
    ]
  );

  const releaseIp = useCallback(
    async (ipRecordId: string): Promise<void> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/ip-addresses/${ipRecordId}`, { method: "DELETE" });
          await fetchAllFromApi();
          pushToast({
            title: "IP released",
            description: "Slot returned to Available.",
            variant: "info",
          });
        } catch (err) {
          pushToast({
            title: "Failed to release IP",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      const target = state.ipAddresses.find((ip) => ip.id === ipRecordId);
      setState((prev) => ({
        ...prev,
        ipAddresses: prev.ipAddresses.filter((ip) => ip.id !== ipRecordId),
      }));
      if (target) {
        appendAudit("release_ip", "IPAddress", `${target.ipAddress} Available`);
      }
      pushToast({
        title: "IP released",
        description: "Slot is now Available.",
        variant: "info",
      });
    },
    [dataMode, fetchAllFromApi, state.ipAddresses, appendAudit, pushToast]
  );

  // ===========================================================================
  // Credentials + Mandatory Audit Log (AES-256 on Backend)
  // ===========================================================================
  const addCredential = useCallback(
    async (input: {
      deviceId: string;
      accessType: AccessType;
      port?: number | null;
      username: string;
      secretValue: string;
      notes?: string;
    }): Promise<Credential | null> => {
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ data: RawCredential }>("/credentials", {
            method: "POST",
            body: {
              device_id: Number(input.deviceId),
              access_type: input.accessType,
              port: input.port,
              username: input.username,
              password: input.secretValue,
              notes: input.notes,
            },
          });
          const created = mapCredential(res.data);
          await fetchAllFromApi();
          pushToast({
            title: "Credential encrypted & saved",
            description: `${input.accessType} access secured with AES-256.`,
            variant: "success",
          });
          return created;
        } catch (err) {
          pushToast({
            title: "Failed to save credential",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return null;
        }
      }

      const created: Credential = {
        ...input,
        id: uid("cred"),
        updatedAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        credentials: [created, ...prev.credentials],
      }));
      appendAudit("create_credential", "Credential", `${input.accessType} (${input.username})`);
      pushToast({
        title: "Credential saved",
        description: `${input.accessType} access added.`,
        variant: "success",
      });
      return created;
    },
    [dataMode, fetchAllFromApi, appendAudit, pushToast]
  );

  const deleteCredential = useCallback(
    async (id: string): Promise<void> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/credentials/${id}`, { method: "DELETE" });
          await fetchAllFromApi();
          pushToast({
            title: "Credential deleted",
            description: "Removed from vault.",
            variant: "info",
          });
        } catch (err) {
          pushToast({
            title: "Failed to delete credential",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      setState((prev) => ({
        ...prev,
        credentials: prev.credentials.filter((c) => c.id !== id),
      }));
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  const revealCredential = useCallback(
    async (
      id: string
    ): Promise<{ ok: boolean; secret?: string; error?: string }> => {
      if (!canRevealPassword) {
        pushToast({
          title: "Access denied",
          description: "Viewer role cannot reveal passwords.",
          variant: "error",
        });
        return { ok: false, error: "Viewer role cannot reveal passwords." };
      }

      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ password: string }>(
            `/credentials/${id}/reveal`,
            {
              method: "POST",
              body: { action: "reveal_password" },
            }
          );
          if (isAdmin) {
            apiRequest<{ data: RawAuditLog[] }>("/audit-logs")
              .then((auditRes) => {
                setState((prev) => ({
                  ...prev,
                  auditLogs: auditRes.data.map(mapAuditLog),
                }));
              })
              .catch(() => null);
          }
          pushToast({
            title: "Password revealed & logged",
            description: "Recorded in Audit Log.",
            variant: "warning",
          });
          return { ok: true, secret: res.password };
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Failed to reveal credential.";
          pushToast({ title: "Access denied", description: msg, variant: "error" });
          return { ok: false, error: msg };
        }
      }

      const cred = state.credentials.find((c) => c.id === id);
      if (!cred) return { ok: false, error: "Credential not found." };
      const device = state.devices.find((d) => d.id === cred.deviceId);
      appendAudit(
        "reveal_password",
        "Credential",
        `${device?.name ?? cred.deviceId} (${cred.accessType})`
      );
      pushToast({
        title: "Password revealed & logged",
        description: "Recorded in Audit Log.",
        variant: "warning",
      });
      return { ok: true, secret: cred.secretValue };
    },
    [
      canRevealPassword,
      dataMode,
      isAdmin,
      state.credentials,
      state.devices,
      appendAudit,
      pushToast,
    ]
  );

  const copyCredential = useCallback(
    async (id: string): Promise<boolean> => {
      if (!canRevealPassword) {
        pushToast({
          title: "Access denied",
          description: "Viewer role cannot copy passwords.",
          variant: "error",
        });
        return false;
      }

      let secretToCopy = "";
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ password: string }>(
            `/credentials/${id}/reveal`,
            {
              method: "POST",
              body: { action: "copy_password" },
            }
          );
          secretToCopy = res.password;
        } catch (err) {
          pushToast({
            title: "Copy failed",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return false;
        }
      } else {
        const cred = state.credentials.find((c) => c.id === id);
        if (!cred) return false;
        secretToCopy = cred.secretValue;
        const device = state.devices.find((d) => d.id === cred.deviceId);
        appendAudit(
          "copy_password",
          "Credential",
          `${device?.name ?? cred.deviceId} (${cred.accessType})`
        );
      }

      try {
        await navigator.clipboard.writeText(secretToCopy);
      } catch {
        // Fallback if clipboard blocked
      }

      pushToast({
        title: "Password copied",
        description: "Copy action recorded in Audit Log.",
        variant: "success",
      });
      return true;
    },
    [
      canRevealPassword,
      dataMode,
      state.credentials,
      state.devices,
      appendAudit,
      pushToast,
    ]
  );

  // ===========================================================================
  // Topologies
  // ===========================================================================
  const createTopology = useCallback(
    async (input: {
      name: string;
      siteId: string | null;
      description?: string;
    }): Promise<Topology | null> => {
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ data: RawTopology }>("/topologies", {
            method: "POST",
            body: {
              name: input.name,
              site_id: input.siteId ? Number(input.siteId) : null,
              description: input.description,
              nodes_json: [],
              edges_json: [],
            },
          });
          const created = mapTopology(res.data);
          await fetchAllFromApi();
          pushToast({
            title: "Topology created",
            description: `${created.name} is ready in Edit Mode.`,
            variant: "success",
          });
          return created;
        } catch (err) {
          pushToast({
            title: "Failed to create topology",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return null;
        }
      }

      const created: Topology = {
        id: uid("topo"),
        name: input.name,
        siteId: input.siteId,
        description: input.description,
        nodes: [],
        edges: [],
        updatedAt: new Date().toISOString(),
      };
      setState((prev) => ({ ...prev, topologies: [...prev.topologies, created] }));
      appendAudit("create_topology", "Topology", created.name);
      pushToast({
        title: "Topology created",
        description: `${created.name} is ready in Edit Mode.`,
        variant: "success",
      });
      return created;
    },
    [dataMode, fetchAllFromApi, appendAudit, pushToast]
  );

  const saveTopologyLayout = useCallback(
    async (
      id: string,
      nodes: TopologyNodeRecord[],
      edges: TopologyEdgeRecord[]
    ): Promise<boolean> => {
      const normalizedEdges = edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        sourceInterface: e.sourceInterface?.trim() || undefined,
        targetInterface: e.targetInterface?.trim() || undefined,
        waypoints:
          e.waypoints && e.waypoints.length > 0
            ? e.waypoints.map((w) => ({ x: Math.round(w.x), y: Math.round(w.y) }))
            : undefined,
        label:
          e.sourceInterface?.trim() || e.targetInterface?.trim()
            ? `${e.sourceInterface?.trim() || ""} → ${e.targetInterface?.trim() || ""}`.trim()
            : e.label,
        linkType: e.linkType ?? "copper",
      }));

      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ data: RawTopology }>(
            `/topologies/${id}`,
            {
              method: "PUT",
              body: {
                nodes_json: nodes.map((n) => ({
                  id: n.id,
                  device_id: Number(n.deviceId),
                  position: n.position,
                })),
                edges_json: normalizedEdges,
              },
            }
          );
          const saved = mapTopology(res.data);
          setState((prev) => ({
            ...prev,
            topologies: prev.topologies.map((t) =>
              t.id === saved.id ? saved : t
            ),
          }));
          pushToast({
            title: "Topology saved",
            description: "Nodes and links updated.",
            variant: "success",
          });
          return true;
        } catch (err) {
          pushToast({
            title: "Failed to save topology",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
          return false;
        }
      }

      const target = state.topologies.find((t) => t.id === id);
      setState((prev) => ({
        ...prev,
        topologies: prev.topologies.map((t) =>
          t.id === id
            ? {
                ...t,
                nodes,
                edges: normalizedEdges,
                updatedAt: new Date().toISOString(),
              }
            : t
        ),
      }));
      appendAudit("save_topology", "Topology", target?.name ?? id);
      pushToast({
        title: "Topology saved",
        description: `${target?.name ?? "Diagram"} updated.`,
        variant: "success",
      });
      return true;
    },
    [dataMode, state.topologies, appendAudit, pushToast]
  );

  const deleteTopology = useCallback(
    async (id: string): Promise<void> => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/topologies/${id}`, { method: "DELETE" });
          await fetchAllFromApi();
          pushToast({
            title: "Topology deleted",
            description: "Diagram removed.",
            variant: "info",
          });
        } catch (err) {
          pushToast({
            title: "Failed to delete topology",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      setState((prev) => ({
        ...prev,
        topologies: prev.topologies.filter((t) => t.id !== id),
      }));
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  // ===========================================================================
  // Native Monitoring Engine & Alert Notifications
  // ===========================================================================
  const updateLibreNmsSettings = useCallback(
    async (patch: {
      syncIntervalMinutes?: 1 | 2 | 5;
      defaultSnmpCommunity?: string;
      defaultSnmpPort?: number;
      pingTimeoutMs?: number;
      downThresholdCount?: number;
      latencyWarnMs?: number;
      cpuWarnPercent?: number;
      cpuCritPercent?: number;
      memWarnPercent?: number;
      memCritPercent?: number;
      retentionDays?: number;
      notifyEmailEnabled?: boolean;
      smtpHost?: string;
      smtpPort?: number;
      smtpEncryption?: "tls" | "ssl" | "none";
      smtpUsername?: string;
      smtpPassword?: string;
      smtpFromAddress?: string;
      smtpFromName?: string;
      alertEmailRecipients?: string;
      notifyWhatsappEnabled?: boolean;
      whatsappProvider?: WhatsAppProvider;
      whatsappApiUrl?: string;
      whatsappApiToken?: string;
      whatsappTargets?: string;
      whatsappSession?: string;
      notifyOnRecovery?: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (dataMode === "api") {
        try {
          await apiRequest("/monitoring/settings", {
            method: "PUT",
            body: {
              ...(patch.syncIntervalMinutes !== undefined
                ? { sync_interval_minutes: patch.syncIntervalMinutes }
                : {}),
              ...(patch.defaultSnmpCommunity
                ? { default_snmp_community: patch.defaultSnmpCommunity }
                : {}),
              ...(patch.defaultSnmpPort !== undefined
                ? { default_snmp_port: patch.defaultSnmpPort }
                : {}),
              ...(patch.pingTimeoutMs !== undefined
                ? { ping_timeout_ms: patch.pingTimeoutMs }
                : {}),
              ...(patch.downThresholdCount !== undefined
                ? { down_threshold_count: patch.downThresholdCount }
                : {}),
              ...(patch.latencyWarnMs !== undefined
                ? { latency_warn_ms: patch.latencyWarnMs }
                : {}),
              ...(patch.cpuWarnPercent !== undefined
                ? { cpu_warn_percent: patch.cpuWarnPercent }
                : {}),
              ...(patch.cpuCritPercent !== undefined
                ? { cpu_crit_percent: patch.cpuCritPercent }
                : {}),
              ...(patch.memWarnPercent !== undefined
                ? { mem_warn_percent: patch.memWarnPercent }
                : {}),
              ...(patch.memCritPercent !== undefined
                ? { mem_crit_percent: patch.memCritPercent }
                : {}),
              ...(patch.retentionDays !== undefined
                ? { retention_days: patch.retentionDays }
                : {}),
              ...(patch.notifyEmailEnabled !== undefined
                ? { notify_email_enabled: patch.notifyEmailEnabled }
                : {}),
              ...(patch.smtpHost !== undefined
                ? { smtp_host: patch.smtpHost || null }
                : {}),
              ...(patch.smtpPort !== undefined
                ? { smtp_port: patch.smtpPort }
                : {}),
              ...(patch.smtpEncryption !== undefined
                ? { smtp_encryption: patch.smtpEncryption }
                : {}),
              ...(patch.smtpUsername !== undefined
                ? { smtp_username: patch.smtpUsername || null }
                : {}),
              ...(patch.smtpPassword
                ? { smtp_password: patch.smtpPassword }
                : {}),
              ...(patch.smtpFromAddress !== undefined
                ? { smtp_from_address: patch.smtpFromAddress || null }
                : {}),
              ...(patch.smtpFromName !== undefined
                ? { smtp_from_name: patch.smtpFromName || "Gunode Alerts" }
                : {}),
              ...(patch.alertEmailRecipients !== undefined
                ? { alert_email_recipients: patch.alertEmailRecipients || null }
                : {}),
              ...(patch.notifyWhatsappEnabled !== undefined
                ? { notify_whatsapp_enabled: patch.notifyWhatsappEnabled }
                : {}),
              ...(patch.whatsappProvider !== undefined
                ? { whatsapp_provider: patch.whatsappProvider }
                : {}),
              ...(patch.whatsappApiUrl !== undefined
                ? { whatsapp_api_url: patch.whatsappApiUrl || null }
                : {}),
              ...(patch.whatsappApiToken
                ? { whatsapp_api_token: patch.whatsappApiToken }
                : {}),
              ...(patch.whatsappTargets !== undefined
                ? { whatsapp_targets: patch.whatsappTargets || null }
                : {}),
              ...(patch.whatsappSession !== undefined
                ? { whatsapp_session: patch.whatsappSession || null }
                : {}),
              ...(patch.notifyOnRecovery !== undefined
                ? { notify_on_recovery: patch.notifyOnRecovery }
                : {}),
            },
          });

          await fetchAllFromApi();
          pushToast({
            title: "Monitoring settings saved",
            description: "Native poller and alert channels updated.",
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Failed to save settings.";
          pushToast({
            title: "Failed to save settings",
            description: message,
            variant: "error",
          });
          return { ok: false, error: message };
        }
      }

      setState((prev) => ({
        ...prev,
        librenms: { ...prev.librenms, ...patch },
      }));
      pushToast({
        title: "Settings saved",
        description: "Monitoring configuration updated.",
        variant: "success",
      });
      return { ok: true };
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  const triggerLibreNmsSync = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setIsSyncingLibreNms(true);
      }

      if (dataMode === "api") {
        try {
          if (silent) {
            // Silent auto-refresh: read latest background-polled overview first;
            // only trigger a poll if the background scheduler hasn't polled recently.
            let monRes = await apiRequest<{
              settings: Record<string, unknown>;
              devices: Array<RawDevice & { latest_telemetry?: RawTelemetry | null }>;
              alerts: RawAlert[];
            }>("/monitoring/overview");

            const lastSyncIso =
              typeof monRes.settings?.last_sync_at === "string"
                ? monRes.settings.last_sync_at
                : "";
            const intervalSec =
              Number(monRes.settings?.sync_interval_minutes ?? 1) * 60;
            const ageSec = lastSyncIso
              ? (Date.now() - new Date(lastSyncIso).getTime()) / 1000
              : Infinity;

            if (ageSec > intervalSec + 10) {
              await apiRequest("/monitoring/poll", { method: "POST" }).catch(
                () => {}
              );
              monRes = await apiRequest<{
                settings: Record<string, unknown>;
                devices: Array<
                  RawDevice & { latest_telemetry?: RawTelemetry | null }
                >;
                alerts: RawAlert[];
              }>("/monitoring/overview");
            }

            const telemetryList: DeviceTelemetry[] = monRes.devices
              .map((d) => d.latest_telemetry)
              .filter((t): t is RawTelemetry => Boolean(t))
              .map(mapTelemetry);

            const statusById = new Map(
              monRes.devices.map((d) => [String(d.id), mapDevice(d)])
            );

            setState((prev) => ({
              ...prev,
              devices: prev.devices.map((d) => statusById.get(d.id) ?? d),
              telemetry: telemetryList,
              libreNmsAlerts: monRes.alerts.map(mapAlert),
              librenms: {
                ...prev.librenms,
                connected: true,
                lastSyncAt:
                  typeof monRes.settings?.last_sync_at === "string"
                    ? monRes.settings.last_sync_at
                    : new Date().toISOString(),
                lastSyncOk:
                  typeof monRes.settings?.last_sync_ok === "boolean"
                    ? monRes.settings.last_sync_ok
                    : prev.librenms.lastSyncOk,
                lastSyncMessage:
                  typeof monRes.settings?.last_sync_message === "string"
                    ? monRes.settings.last_sync_message
                    : prev.librenms.lastSyncMessage,
              },
            }));
            return;
          }

          const res = await apiRequest<{ ok: boolean; message: string }>(
            "/monitoring/poll",
            { method: "POST" }
          );
          await fetchAllFromApi();
          pushToast({
            title: "Native poll complete",
            description: res.message,
            variant: "success",
          });
        } catch (err) {
          if (!silent) {
            await fetchAllFromApi().catch(() => {});
            pushToast({
              title: "Monitoring poll failed",
              description:
                err instanceof Error ? err.message : "Unable to poll devices.",
              variant: "warning",
            });
          }
        } finally {
          if (!silent) {
            setIsSyncingLibreNms(false);
          }
        }
        return;
      }

      if (!silent) {
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        devices: prev.devices.map((d) => ({ ...d, lastPolledAt: now })),
        librenms: { ...prev.librenms, connected: true, lastSyncAt: now },
      }));
      if (!silent) {
        appendAudit("librenms_sync", "System", "Manual native device poll");
        setIsSyncingLibreNms(false);
        pushToast({
          title: "Devices polled",
          description: "Live telemetry refreshed.",
          variant: "success",
        });
      }
    },
    [dataMode, fetchAllFromApi, appendAudit, pushToast]
  );

  const pollSingleDevice = useCallback(
    async (deviceId: string): Promise<{ ok: boolean; message: string }> => {
      if (dataMode === "api") {
        try {
          const res = await apiRequest<{ ok: boolean; message: string }>(
            `/devices/${deviceId}/poll`,
            { method: "POST" }
          );
          await fetchAllFromApi();
          pushToast({
            title: "Probe complete",
            description: res.message,
            variant: "success",
          });
          return { ok: true, message: res.message };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Probe failed.";
          pushToast({
            title: "Probe failed",
            description: msg,
            variant: "error",
          });
          return { ok: false, message: msg };
        }
      }
      return { ok: true, message: "Probe OK (Demo mode)" };
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  const testEmailNotification = useCallback(
    async (recipient?: string): Promise<{ ok: boolean; message: string }> => {
      if (dataMode !== "api") {
        return { ok: true, message: "Test email sent (Demo mode)" };
      }
      try {
        const res = await apiRequest<{ ok: boolean; message: string }>(
          "/monitoring/test-email",
          {
            method: "POST",
            body: recipient ? { recipient } : {},
          }
        );
        pushToast({
          title: "Test email sent",
          description: res.message,
          variant: "success",
        });
        return { ok: true, message: res.message };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Email test failed.";
        pushToast({
          title: "Email test failed",
          description: msg,
          variant: "error",
        });
        return { ok: false, message: msg };
      }
    },
    [dataMode, pushToast]
  );

  const testWhatsAppNotification = useCallback(
    async (target?: string): Promise<{ ok: boolean; message: string }> => {
      if (dataMode !== "api") {
        return { ok: true, message: "Test WhatsApp sent (Demo mode)" };
      }
      try {
        const res = await apiRequest<{ ok: boolean; message: string }>(
          "/monitoring/test-whatsapp",
          {
            method: "POST",
            body: target ? { target } : {},
          }
        );
        pushToast({
          title: "Test WhatsApp sent",
          description: res.message,
          variant: "success",
        });
        return { ok: true, message: res.message };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "WhatsApp test failed.";
        pushToast({
          title: "WhatsApp test failed",
          description: msg,
          variant: "error",
        });
        return { ok: false, message: msg };
      }
    },
    [dataMode, pushToast]
  );

  const acknowledgeLibreNmsAlert = useCallback(
    async (alertId: string) => {
      if (dataMode === "api") {
        try {
          await apiRequest(`/monitoring/alerts/${alertId}/acknowledge`, {
            method: "POST",
          });
          await fetchAllFromApi();
          pushToast({
            title: "Alert updated",
            description: "Acknowledgement saved.",
            variant: "info",
          });
        } catch (err) {
          pushToast({
            title: "Failed to update alert",
            description: err instanceof Error ? err.message : "API Error",
            variant: "error",
          });
        }
        return;
      }

      setState((prev) => ({
        ...prev,
        libreNmsAlerts: prev.libreNmsAlerts.map((a) =>
          a.id === alertId ? { ...a, acknowledged: !a.acknowledged } : a
        ),
      }));
    },
    [dataMode, fetchAllFromApi, pushToast]
  );

  const linkDeviceLibreNmsId = useCallback(
    async (deviceId: string, librenmsDeviceId: number) => {
      if (dataMode === "api") {
        await updateDevice(deviceId, { librenmsDeviceId });
        return;
      }

      setState((prev) => ({
        ...prev,
        devices: prev.devices.map((d) =>
          d.id === deviceId ? { ...d, librenmsDeviceId } : d
        ),
      }));
    },
    [dataMode, updateDevice]
  );

  const setActiveUserId = useCallback((id: string) => {
    setState((prev) => ({ ...prev, activeUserId: id }));
  }, []);

  const addUser = useCallback(
    async (input: {
      name: string;
      username: string;
      email?: string;
      role: UserRole;
      password: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!canCreateUsers) {
        return { ok: false, error: "Your role cannot create users." };
      }
      if (dataMode === "api") {
        try {
          await apiRequest("/users", {
            method: "POST",
            body: {
              name: input.name.trim(),
              username: input.username.trim().toLowerCase(),
              email: input.email?.trim() || null,
              role: input.role,
              password: input.password,
            },
          });
          await fetchAllFromApi();
          pushToast({
            title: "User created",
            description: `${input.name} (@${input.username}) added.`,
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to create user.",
          };
        }
      }

      const normalizedUsername = input.username.trim().toLowerCase();
      if (state.users.some((u) => u.username.toLowerCase() === normalizedUsername)) {
        return { ok: false, error: `Username "@${normalizedUsername}" is already taken.` };
      }
      if (!isAdmin && input.role === "admin") {
        return { ok: false, error: "Operators cannot create Admin accounts." };
      }
      const created: UserAccount = {
        id: uid("usr"),
        name: input.name.trim(),
        username: normalizedUsername,
        email: input.email?.trim() || undefined,
        role: input.role,
        lastActiveAt: new Date().toISOString(),
      };
      setState((prev) => ({ ...prev, users: [...prev.users, created] }));
      appendAudit("create_user", "User", `${created.name} (@${created.username})`);
      pushToast({
        title: "User created",
        description: `${created.name} (@${created.username}) added.`,
        variant: "success",
      });
      return { ok: true };
    },
    [canCreateUsers, dataMode, fetchAllFromApi, state.users, isAdmin, appendAudit, pushToast]
  );

  const updateUser = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        username?: string;
        email?: string | null;
        role?: UserRole;
        password?: string;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!isAdmin) {
        return { ok: false, error: "Only Admins can edit users." };
      }
      if (dataMode === "api") {
        try {
          await apiRequest(`/users/${id}`, {
            method: "PUT",
            body: {
              ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
              ...(patch.username !== undefined
                ? { username: patch.username.trim().toLowerCase() }
                : {}),
              ...(patch.email !== undefined
                ? { email: patch.email ? patch.email.trim() : null }
                : {}),
              ...(patch.role !== undefined ? { role: patch.role } : {}),
              ...(patch.password ? { password: patch.password } : {}),
            },
          });
          await fetchAllFromApi();
          pushToast({
            title: "User updated",
            description: "Changes saved.",
            variant: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to update user.",
          };
        }
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === id
            ? {
                ...u,
                name: patch.name ?? u.name,
                username: patch.username ? patch.username.toLowerCase() : u.username,
                email:
                  patch.email !== undefined
                    ? patch.email || undefined
                    : u.email,
                role: patch.role ?? u.role,
              }
            : u
        ),
      }));
      pushToast({
        title: "User updated",
        description: "Changes saved.",
        variant: "success",
      });
      return { ok: true };
    },
    [isAdmin, dataMode, fetchAllFromApi, pushToast]
  );

  const deleteUser = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      if (!isAdmin) {
        pushToast({
          title: "Access denied",
          description: "Only Admins can delete users.",
          variant: "error",
        });
        return { ok: false, error: "Only Admins can delete users." };
      }
      if (id === activeUser.id) {
        return { ok: false, error: "You cannot delete your own active account." };
      }
      if (dataMode === "api") {
        try {
          await apiRequest(`/users/${id}`, { method: "DELETE" });
          await fetchAllFromApi();
          pushToast({
            title: "User deleted",
            description: "Account removed.",
            variant: "info",
          });
          return { ok: true };
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Failed to delete user.";
          pushToast({ title: "Delete failed", description: msg, variant: "error" });
          return { ok: false, error: msg };
        }
      }

      const target = state.users.find((u) => u.id === id);
      setState((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.id !== id),
      }));
      if (target) {
        appendAudit("delete_user", "User", `${target.name} (@${target.username})`);
      }
      pushToast({
        title: "User deleted",
        description: `${target?.name ?? "User"} removed.`,
        variant: "info",
      });
      return { ok: true };
    },
    [isAdmin, activeUser.id, dataMode, fetchAllFromApi, state.users, appendAudit, pushToast]
  );

  const updateUserRole = useCallback(
    async (id: string, role: UserRole) => {
      await updateUser(id, { role });
    },
    [updateUser]
  );

  const resetDemoData = useCallback(() => {
    if (dataMode === "api") {
      void fetchAllFromApi();
      pushToast({
        title: "Data refreshed",
        description: "Synced latest state from server.",
        variant: "info",
      });
      return;
    }
    setState(makeInitialState());
    window.localStorage.removeItem(STORAGE_KEY);
    pushToast({
      title: "Demo data reset",
      description: "Restored initial sample data.",
      variant: "info",
    });
  }, [dataMode, fetchAllFromApi, pushToast]);

  const value: GunodeContextValue = {
    hydrated,
    dataMode,
    isAuthenticated,
    isLoadingApi,
    loginWithApi,
    logout,
    enterOfflineDemoMode,
    switchToApiLogin,
    refreshFromApi,
    theme,
    toggleTheme,
    sites: state.sites,
    selectedSiteId,
    setSelectedSiteId,
    subnets: state.subnets,
    devices: state.devices,
    ipAddresses: state.ipAddresses,
    credentials: state.credentials,
    topologies: state.topologies,
    auditLogs: state.auditLogs,
    users: state.users,
    librenms: state.librenms,
    telemetry: state.telemetry,
    libreNmsAlerts: state.libreNmsAlerts,
    activeUser,
    setActiveUserId,
    canEdit,
    canRevealPassword,
    isAdmin,
    canViewUsers,
    canCreateUsers,
    canManageUsers,
    slideOver,
    openDeviceDrawer,
    closeDeviceDrawer,
    globalSearch,
    setGlobalSearch,
    toasts,
    pushToast,
    dismissToast,
    addSite,
    updateSite,
    deleteSite,
    pingSiteGateway,
    addDevice,
    updateDevice,
    deleteDevice,
    addSubnet,
    deleteSubnet,
    allocateIp,
    releaseIp,
    addCredential,
    deleteCredential,
    revealCredential,
    copyCredential,
    createTopology,
    saveTopologyLayout,
    deleteTopology,
    updateLibreNmsSettings,
    triggerLibreNmsSync,
    pollSingleDevice,
    testEmailNotification,
    testWhatsAppNotification,
    isSyncingLibreNms,
    acknowledgeLibreNmsAlert,
    linkDeviceLibreNmsId,
    addUser,
    updateUser,
    deleteUser,
    updateUserRole,
    resetDemoData,
  };

  return (
    <GunodeContext.Provider value={value}>{children}</GunodeContext.Provider>
  );
}

export function useGunode(): GunodeContextValue {
  const ctx = useContext(GunodeContext);
  if (!ctx) {
    throw new Error("useGunode must be used inside GunodeProvider");
  }
  return ctx;
}
