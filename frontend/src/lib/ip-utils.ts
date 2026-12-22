export interface ParsedCidr {
  baseIp: string;
  prefix: number;
  networkInt: number;
  broadcastInt: number;
  firstHostInt: number;
  lastHostInt: number;
  totalUsable: number;
}

export function ipToInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = (result << 8) + num;
  }
  return result >>> 0;
}

export function intToIp(num: number): string {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join(".");
}

export function parseCidr(cidr: string): ParsedCidr | null {
  const trimmed = cidr.trim();
  const [ipPart, prefixPart] = trimmed.split("/");
  if (!ipPart || !prefixPart) return null;
  const prefix = Number(prefixPart);
  if (!Number.isInteger(prefix) || prefix < 22 || prefix > 30) return null;
  const ipInt = ipToInt(ipPart);
  if (ipInt === null) return null;

  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  const networkInt = (ipInt & mask) >>> 0;
  const hostBits = 32 - prefix;
  const totalAddresses = Math.pow(2, hostBits);
  const broadcastInt = (networkInt + totalAddresses - 1) >>> 0;
  const firstHostInt = (networkInt + 1) >>> 0;
  const lastHostInt = (broadcastInt - 1) >>> 0;
  const totalUsable = Math.max(0, totalAddresses - 2);

  return {
    baseIp: intToIp(networkInt),
    prefix,
    networkInt,
    broadcastInt,
    firstHostInt,
    lastHostInt,
    totalUsable,
  };
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  const parsed = parseCidr(cidr);
  const ipInt = ipToInt(ip);
  if (!parsed || ipInt === null) return false;
  return ipInt >= parsed.firstHostInt && ipInt <= parsed.lastHostInt;
}

export interface HostIpSlot {
  ip: string;
  lastOctet: number;
}

/**
 * Generates usable host IPs for a CIDR block (e.g. .1 to .254 for /24).
 */
export function generateHostSlots(cidr: string): HostIpSlot[] {
  const parsed = parseCidr(cidr);
  if (!parsed) return [];

  const slots: HostIpSlot[] = [];
  // Cap grid to 512 slots if someone enters a /22 or /23 for smooth DOM rendering
  const limit = Math.min(parsed.totalUsable, 512);
  for (let i = 0; i < limit; i++) {
    const current = (parsed.firstHostInt + i) >>> 0;
    slots.push({
      ip: intToIp(current),
      lastOctet: current & 255,
    });
  }
  return slots;
}
