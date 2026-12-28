export type UserRole = "admin" | "operator" | "viewer";

export type DeviceType =
  | "router"
  | "switch"
  | "server"
  | "nas"
  | "ap"
  | "firewall";

export type DeviceStatus = "up" | "down" | "unknown";

export type IpStatus = "available" | "used" | "reserved" | "dhcp";

export type AccessType =
  | "SSH"
  | "Winbox"
  | "WebGUI"
  | "IPMI"
  | "SMB/NAS"
  | "SNMP";

export type BandwidthType = "Broadband" | "Dedicated" | "Local Loop";

export type GatewayStatus = "online" | "timeout" | "unknown";

export type MonitorMode = "icmp" | "icmp_snmp" | "tcp" | "disabled";

export type WhatsAppProvider = "fonnte" | "wablas" | "waha" | "custom";

export interface SiteProvider {
  name: string;
  bandwidthMbps?: number;
  bandwidthType: BandwidthType;
  gatewayIp?: string;
  gatewayStatus: GatewayStatus;
  latencyMs?: number | null;
  publicIp?: string;
}

export interface Site {
  id: string;
  name: string;
  code: string;
  address?: string;
  description?: string;
  networkProvider?: string;
  bandwidthMbps?: number;
  bandwidthType?: BandwidthType;
  gatewayIp?: string;
  gatewayStatus: GatewayStatus;
  publicIp?: string;
  providers?: SiteProvider[];
  uplinkStatus: "online" | "degraded" | "offline";
  uplinkLabel: string;
  latencyMs?: number;
}

export interface Subnet {
  id: string;
  siteId: string;
  name: string;
  vlanId: number | null;
  cidr: string;
  gateway: string;
  dnsServers?: string;
  description?: string;
}

export interface Device {
  id: string;
  siteId: string;
  name: string;
  type: DeviceType;
  vendor?: string;
  model?: string;
  serialNumber?: string;
  primaryIp: string;
  monitorMode?: MonitorMode;
  snmpPort?: number;
  tcpPort?: number | null;
  hasCustomSnmpCommunity?: boolean;
  consecutiveFailures?: number;
  librenmsDeviceId?: number | null;
  status: DeviceStatus;
  lastPolledAt: string;
  uptimeText?: string;
  notes?: string;
}

export interface IpAddress {
  id: string;
  subnetId: string;
  deviceId: string | null;
  ipAddress: string;
  status: IpStatus;
  label?: string;
  updatedAt: string;
}

export interface Credential {
  id: string;
  deviceId: string;
  accessType: AccessType;
  port?: number | null;
  username: string;
  /** Stored obfuscated in frontend demo; Laravel AES-256 encrypted in PRD 03 */
  secretValue: string;
  notes?: string;
  updatedAt: string;
}

export interface TopologyNodeRecord {
  id: string;
  deviceId: string;
  position: { x: number; y: number };
}

export interface TopologyEdgeRecord {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  sourceInterface?: string;
  targetInterface?: string;
  waypoints?: Array<{ x: number; y: number }>;
  label?: string;
  linkType?: "fiber" | "copper" | "vpn" | "wireless";
}

export interface Topology {
  id: string;
  siteId: string | null;
  name: string;
  description?: string;
  nodes: TopologyNodeRecord[];
  edges: TopologyEdgeRecord[];
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action:
    | "reveal_password"
    | "copy_password"
    | "create_credential"
    | "delete_credential"
    | "create_site"
    | "update_site"
    | "delete_site"
    | "create_user"
    | "update_user"
    | "delete_user"
    | "create_device"
    | "update_device"
    | "delete_device"
    | "allocate_ip"
    | "release_ip"
    | "save_topology"
    | "create_topology"
    | "delete_topology"
    | "librenms_sync";
  targetType:
    | "Credential"
    | "Site"
    | "User"
    | "Device"
    | "IPAddress"
    | "Topology"
    | "System";
  targetName: string;
  ipAddress: string;
  createdAt: string;
}

export interface UserAccount {
  id: string;
  name: string;
  username: string;
  email?: string;
  role: UserRole;
  lastActiveAt: string;
}

export interface LibreNmsSettings {
  baseUrl: string;
  apiTokenMasked: string;
  syncIntervalMinutes: 1 | 2 | 5;
  connected: boolean;
  lastSyncAt: string;
  lastSyncOk?: boolean | null;
  lastSyncMessage?: string | null;
  // Native Poller
  defaultSnmpPort?: number;
  defaultSnmpCommunityConfigured?: boolean;
  defaultSnmpCommunityMasked?: string;
  pingTimeoutMs?: number;
  downThresholdCount?: number;
  latencyWarnMs?: number;
  cpuWarnPercent?: number;
  cpuCritPercent?: number;
  memWarnPercent?: number;
  memCritPercent?: number;
  retentionDays?: number;
  // Email (SMTP) Alerts
  notifyEmailEnabled?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpEncryption?: "tls" | "ssl" | "none";
  smtpUsername?: string;
  smtpPasswordConfigured?: boolean;
  smtpPasswordMasked?: string;
  smtpFromAddress?: string;
  smtpFromName?: string;
  alertEmailRecipients?: string;
  // WhatsApp Alerts
  notifyWhatsappEnabled?: boolean;
  whatsappProvider?: WhatsAppProvider;
  whatsappApiUrl?: string;
  whatsappTokenConfigured?: boolean;
  whatsappTokenMasked?: string;
  whatsappTargets?: string;
  whatsappSession?: string;
  notifyOnRecovery?: boolean;
}

export interface DeviceTelemetry {
  deviceId: string;
  os: string;
  snmpStatus: "ok" | "timeout" | "unmapped";
  pingMs: number | null;
  cpuPercent: number;
  memPercent: number;
  portsUp: number;
  portsTotal: number;
  trafficInMbps: number;
  trafficOutMbps: number;
}

export interface LibreNmsAlert {
  id: string;
  deviceId: string;
  severity: "critical" | "warning";
  rule: string;
  message: string;
  triggeredAt: string;
  acknowledged: boolean;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: "success" | "error" | "info" | "warning";
}
