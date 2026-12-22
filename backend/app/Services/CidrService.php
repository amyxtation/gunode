<?php

namespace App\Services;

class CidrService
{
    /**
     * Parse IPv4 CIDR string (e.g., 10.10.10.0/24).
     *
     * @return array{
     *     normalized: string,
     *     network_int: int,
     *     broadcast_int: int,
     *     first_host_int: int,
     *     last_host_int: int,
     *     prefix: int,
     *     usable_capacity: int
     * }|null
     */
    public function parse(string $cidr): ?array
    {
        $parts = explode('/', trim($cidr));
        if (count($parts) !== 2) {
            return null;
        }

        [$ipPart, $prefixPart] = $parts;
        if (! filter_var($ipPart, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return null;
        }

        if (! ctype_digit($prefixPart)) {
            return null;
        }

        $prefix = (int) $prefixPart;
        if ($prefix < 16 || $prefix > 30) {
            return null;
        }

        $ipInt = $this->ipToUnsigned($ipPart);
        $mask = $prefix === 0 ? 0 : (0xFFFFFFFF << (32 - $prefix)) & 0xFFFFFFFF;
        $networkInt = $ipInt & $mask;
        $hostCount = 1 << (32 - $prefix);
        $broadcastInt = $networkInt + $hostCount - 1;

        return [
            'normalized' => long2ip($networkInt).'/'.$prefix,
            'network_int' => $networkInt,
            'broadcast_int' => $broadcastInt,
            'first_host_int' => $networkInt + 1,
            'last_host_int' => $broadcastInt - 1,
            'prefix' => $prefix,
            'usable_capacity' => max(0, $hostCount - 2),
        ];
    }

    public function isHostInCidr(string $ip, string $cidr): bool
    {
        if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return false;
        }

        $parsed = $this->parse($cidr);
        if ($parsed === null) {
            return false;
        }

        $ipInt = $this->ipToUnsigned($ip);

        return $ipInt >= $parsed['first_host_int'] && $ipInt <= $parsed['last_host_int'];
    }

    public function cidrsOverlap(string $cidrA, string $cidrB): bool
    {
        $a = $this->parse($cidrA);
        $b = $this->parse($cidrB);
        if (! $a || ! $b) {
            return false;
        }

        return $a['network_int'] <= $b['broadcast_int']
            && $b['network_int'] <= $a['broadcast_int'];
    }

    /**
     * Expand usable host IPs for IPAM grid visualization (.1 to .254 for /24).
     *
     * @return array<int, array{ip_address: string, last_octet: int}>
     */
    public function expandHostSlots(string $cidr, int $maxSlots = 512): array
    {
        $parsed = $this->parse($cidr);
        if (! $parsed) {
            return [];
        }

        $slots = [];
        $count = min($parsed['usable_capacity'], $maxSlots);
        for ($i = 0; $i < $count; $i++) {
            $current = $parsed['first_host_int'] + $i;
            $slots[] = [
                'ip_address' => long2ip($current),
                'last_octet' => $current & 0xFF,
            ];
        }

        return $slots;
    }

    private function ipToUnsigned(string $ip): int
    {
        return (int) sprintf('%u', ip2long($ip));
    }
}
