<?php

namespace App\Services;

use App\Models\Device;
use App\Models\DeviceInterface;
use App\Models\DeviceInterfaceCounter;
use App\Models\DeviceInterfaceSnapshot;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\LibreNmsAlert;
use App\Models\PollerSetting;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;
use Throwable;

class NativePollerService
{
    public function __construct(
        private readonly SnmpV2cClient $snmp,
        private readonly AlertNotificationService $notifier,
    ) {}

    /**
     * Poll all enabled devices in parallel (ICMP/TCP + SNMPv2c), record telemetry,
     * evaluate native alert rules, and prune old snapshots.
     *
     * @return array{
     *     ok: bool,
     *     polled: int,
     *     up: int,
     *     down: int,
     *     snmp_ok: int,
     *     alerts_opened: int,
     *     alerts_resolved: int,
     *     duration_ms: int,
     *     message: string
     * }
     */
    public function pollAll(): array
    {
        $startedAt = microtime(true);
        $settings = PollerSetting::currentOrCreate();

        $devices = Device::with(['site:id,name,code', 'interfaceCounter'])
            ->where('monitor_mode', '!=', 'disabled')
            ->whereNotNull('primary_ip')
            ->orderBy('id')
            ->get();

        if ($devices->isEmpty()) {
            $summary = 'No monitored devices with an IP address found.';
            $settings->update([
                'last_sync_at' => now(),
                'last_sync_ok' => true,
                'last_sync_message' => $summary,
            ]);

            return [
                'ok' => true,
                'polled' => 0,
                'up' => 0,
                'down' => 0,
                'snmp_ok' => 0,
                'alerts_opened' => 0,
                'alerts_resolved' => 0,
                'duration_ms' => (int) round((microtime(true) - $startedAt) * 1000),
                'message' => $summary,
            ];
        }

        // Step 1: Run ICMP reachability probes concurrently in parallel batches
        $icmpDevices = $devices->filter(
            fn (Device $d) => in_array($d->monitor_mode, ['icmp', 'icmp_snmp'], true)
        );
        $icmpResults = $this->runParallelIcmp($icmpDevices->all(), (int) ($settings->ping_timeout_ms ?: 1500));

        // Step 2: Process each device (TCP fallback, SNMPv2c telemetry, alert rules)
        $now = now();
        $polled = 0;
        $up = 0;
        $down = 0;
        $snmpOk = 0;
        $alertsOpened = 0;
        $alertsResolved = 0;

        foreach ($devices as $device) {
            $ip = $this->stripCidrMask((string) $device->primary_ip);
            if ($ip === '') {
                continue;
            }

            $probe = $device->monitor_mode === 'tcp'
                ? $this->probeTcp($ip, (int) ($device->tcp_port ?: 22), (int) ($settings->ping_timeout_ms ?: 1500))
                : ($icmpResults[$device->id] ?? ['up' => false, 'ping_ms' => null]);

            $outcome = $this->recordProbeAndEvaluate($device, $ip, $probe, $settings, $now, false);
            $polled++;
            if ($outcome['status'] === 'up') {
                $up++;
            } else {
                $down++;
            }
            if ($outcome['snmp_status'] === 'ok') {
                $snmpOk++;
            }
            $alertsOpened += $outcome['alerts_opened'];
            $alertsResolved += $outcome['alerts_resolved'];
        }

        // Step 3: Retention pruning for snapshots older than retention_days
        $retentionDays = max(1, (int) ($settings->retention_days ?: 30));
        $cutoff = $now->copy()->subDays($retentionDays);
        DeviceTelemetrySnapshot::where('polled_at', '<', $cutoff)->delete();
        DeviceInterfaceSnapshot::where('polled_at', '<', $cutoff)->delete();

        $durationMs = (int) round((microtime(true) - $startedAt) * 1000);
        $summary = "Native poll complete in {$durationMs}ms ({$polled} devices: {$up} up, {$down} down, {$snmpOk} SNMP OK).";

        $settings->update([
            'last_sync_at' => $now,
            'last_sync_ok' => true,
            'last_sync_message' => $summary,
        ]);

        return [
            'ok' => true,
            'polled' => $polled,
            'up' => $up,
            'down' => $down,
            'snmp_ok' => $snmpOk,
            'alerts_opened' => $alertsOpened,
            'alerts_resolved' => $alertsResolved,
            'duration_ms' => $durationMs,
            'message' => $summary,
        ];
    }

    /**
     * Poll a single device immediately and return full diagnostic telemetry.
     *
     * @return array<string, mixed>
     */
    public function pollSingleDevice(Device $device): array
    {
        $device->loadMissing(['site:id,name,code', 'interfaceCounter']);
        $settings = PollerSetting::currentOrCreate();
        $ip = $this->stripCidrMask((string) $device->primary_ip);

        if ($ip === '') {
            return [
                'ok' => false,
                'message' => 'Device does not have a valid Primary IP address.',
            ];
        }

        if ($device->monitor_mode === 'disabled') {
            return [
                'ok' => false,
                'message' => 'Monitoring is disabled for this device.',
            ];
        }

        $timeoutMs = (int) ($settings->ping_timeout_ms ?: 1500);
        $probe = $device->monitor_mode === 'tcp'
            ? $this->probeTcp($ip, (int) ($device->tcp_port ?: 22), $timeoutMs)
            : ($this->runParallelIcmp([$device], $timeoutMs)[$device->id] ?? ['up' => false, 'ping_ms' => null]);

        $outcome = $this->recordProbeAndEvaluate($device, $ip, $probe, $settings, now(), true);

        return [
            'ok' => true,
            'device_id' => $device->id,
            'status' => $outcome['status'],
            'ping_ms' => $outcome['ping_ms'],
            'snmp_status' => $outcome['snmp_status'],
            'cpu_percent' => $outcome['cpu_percent'],
            'mem_percent' => $outcome['mem_percent'],
            'ports_up' => $outcome['ports_up'],
            'ports_total' => $outcome['ports_total'],
            'traffic_in_mbps' => $outcome['traffic_in_mbps'],
            'traffic_out_mbps' => $outcome['traffic_out_mbps'],
            'uptime_text' => $outcome['uptime_text'],
            'os' => $outcome['os'],
            'message' => $outcome['status'] === 'up'
                ? "Probe OK ({$ip}: {$outcome['ping_ms']} ms, SNMP: {$outcome['snmp_status']})."
                : "Probe Timeout ({$ip} unreachable).",
        ];
    }

    /**
     * Lightweight real-time 1-second ping probe (no SNMP, no DB snapshot write).
     *
     * @return array{ok: bool, device_id: int, ip: string, up: bool, ping_ms: ?float, timestamp: string}
     */
    public function livePingDevice(Device $device): array
    {
        $ip = $this->stripCidrMask((string) $device->primary_ip);
        if ($ip === '') {
            return [
                'ok' => false,
                'device_id' => $device->id,
                'ip' => '',
                'up' => false,
                'ping_ms' => null,
                'timestamp' => now()->toIso8601String(),
            ];
        }

        $probe = $device->monitor_mode === 'tcp'
            ? $this->probeTcp($ip, (int) ($device->tcp_port ?: 22), 900)
            : ($this->runParallelIcmp([$device], 900)[$device->id] ?? ['up' => false, 'ping_ms' => null]);

        return [
            'ok' => true,
            'device_id' => $device->id,
            'ip' => $ip,
            'up' => (bool) $probe['up'],
            'ping_ms' => $probe['ping_ms'],
            'timestamp' => now()->toIso8601String(),
        ];
    }

    /**
     * Execute OS ICMP pings concurrently in parallel batches (up to 16 at once).
     *
     * @param  array<int, Device>  $devices
     * @return array<int, array{up: bool, ping_ms: ?float}>
     */
    public function runParallelIcmp(array $devices, int $timeoutMs = 1500): array
    {
        $results = [];
        $isWindows = PHP_OS_FAMILY === 'Windows';
        $linuxTimeoutSec = max(1, (int) ceil($timeoutMs / 1000));

        foreach (array_chunk($devices, 16) as $batch) {
            /** @var array<int, Process> $processes */
            $processes = [];

            foreach ($batch as $device) {
                $ip = $this->stripCidrMask((string) $device->primary_ip);
                if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                    $results[$device->id] = ['up' => false, 'ping_ms' => null];
                    continue;
                }

                $cmd = $isWindows
                    ? ['ping', '-n', '1', '-w', (string) $timeoutMs, $ip]
                    : ['ping', '-c', '1', '-W', (string) $linuxTimeoutSec, $ip];

                $proc = new Process($cmd);
                $proc->setTimeout(4);
                $proc->start();
                $processes[$device->id] = $proc;
            }

            foreach ($processes as $deviceId => $proc) {
                $proc->wait();
                $output = $proc->getOutput().' '.$proc->getErrorOutput();
                $results[$deviceId] = $this->parsePingOutput($proc->isSuccessful(), $output);
            }
        }

        return $results;
    }

    /**
     * @return array{up: bool, ping_ms: ?float}
     */
    public function parsePingOutput(bool $exitSuccess, string $output): array
    {
        if (! $exitSuccess) {
            return ['up' => false, 'ping_ms' => null];
        }

        if (preg_match('/(?:time|waktu)\s*<\s*1\s*ms/i', $output)) {
            return ['up' => true, 'ping_ms' => 0.5];
        }
        if (preg_match('/(?:time|waktu)\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*ms/i', $output, $m)) {
            return ['up' => true, 'ping_ms' => round((float) $m[1], 2)];
        }
        if (preg_match('/TTL\s*=\s*\d+/i', $output)) {
            return ['up' => true, 'ping_ms' => 1.0];
        }

        return ['up' => false, 'ping_ms' => null];
    }

    /**
     * TCP port connect probe with latency measurement.
     *
     * @return array{up: bool, ping_ms: ?float}
     */
    public function probeTcp(string $ip, int $port, int $timeoutMs = 1500): array
    {
        $start = microtime(true);
        $timeoutSec = max(0.5, $timeoutMs / 1000);
        $sock = @stream_socket_client("tcp://{$ip}:{$port}", $errno, $errstr, $timeoutSec);
        if (! $sock) {
            return ['up' => false, 'ping_ms' => null];
        }
        @fclose($sock);

        return [
            'up' => true,
            'ping_ms' => round((microtime(true) - $start) * 1000, 2),
        ];
    }

    /**
     * Collect SNMPv2c telemetry for an online device (Uptime, OS, CPU, Mem, Ports, 64-bit Traffic Mbps).
     *
     * @return array{
     *     snmp_status: string,
     *     os: ?string,
     *     uptime_text: ?string,
     *     cpu_percent: int,
     *     mem_percent: int,
     *     ports_up: int,
     *     ports_total: int,
     *     traffic_in_mbps: float,
     *     traffic_out_mbps: float
     * }
     */
    public function collectSnmpTelemetry(Device $device, string $ip, PollerSetting $settings, Carbon $now): array
    {
        $community = $device->decryptedSnmpCommunity() ?? $settings->decryptedSnmpCommunity();
        $port = (int) ($device->snmp_port ?: ($settings->default_snmp_port ?: 161));

        // 1. Basic system info (sysDescr, sysUpTime, sysName)
        $sys = $this->snmp->get($ip, $community, [
            '1.3.6.1.2.1.1.1.0', // sysDescr
            '1.3.6.1.2.1.1.3.0', // sysUpTime (hundredths of a second)
            '1.3.6.1.2.1.1.5.0', // sysName
        ], $port, 1.5);

        if ($sys === null || empty($sys)) {
            return [
                'snmp_status' => 'timeout',
                'os' => null,
                'uptime_text' => null,
                'cpu_percent' => 0,
                'mem_percent' => 0,
                'ports_up' => 0,
                'ports_total' => 0,
                'traffic_in_mbps' => 0.0,
                'traffic_out_mbps' => 0.0,
            ];
        }

        $sysDescr = trim((string) ($sys['1.3.6.1.2.1.1.1.0'] ?? ''));
        $osLabel = $this->shortenSysDescr($sysDescr);
        $uptimeTicks = isset($sys['1.3.6.1.2.1.1.3.0']) && is_numeric($sys['1.3.6.1.2.1.1.3.0'])
            ? (int) $sys['1.3.6.1.2.1.1.3.0']
            : null;
        $uptimeText = $uptimeTicks !== null ? $this->formatUptime(intdiv($uptimeTicks, 100)) : null;

        $prevCounter = $device->interfaceCounter;
        $cpuBusyTicks = null;
        $cpuTotalTicks = null;

        // 2. CPU %: Prefer UCD-SNMP raw tick delta (accurate realtime for Synology DSM / Linux),
        //    fallback to HOST-RESOURCES-MIB::hrProcessorLoad (MikroTik RouterOS, Arista EOS, Cisco).
        $cpuPercent = 0;
        $cpuResolved = false;
        try {
            $ucdCpu = $this->snmp->get($ip, $community, [
                '1.3.6.1.4.1.2021.11.11.0', // ssCpuIdle
                '1.3.6.1.4.1.2021.11.50.0', // ssCpuRawUser
                '1.3.6.1.4.1.2021.11.51.0', // ssCpuRawNice
                '1.3.6.1.4.1.2021.11.52.0', // ssCpuRawSystem
                '1.3.6.1.4.1.2021.11.53.0', // ssCpuRawIdle
                '1.3.6.1.4.1.2021.11.54.0', // ssCpuRawWait
                '1.3.6.1.4.1.2021.11.55.0', // ssCpuRawKernel
                '1.3.6.1.4.1.2021.11.56.0', // ssCpuRawInterrupt
            ], $port, 1.2);

            if (
                is_array($ucdCpu) &&
                isset($ucdCpu['1.3.6.1.4.1.2021.11.50.0'], $ucdCpu['1.3.6.1.4.1.2021.11.53.0']) &&
                is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.50.0']) &&
                is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.53.0'])
            ) {
                $user = (float) $ucdCpu['1.3.6.1.4.1.2021.11.50.0'];
                $nice = is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.51.0'] ?? null) ? (float) $ucdCpu['1.3.6.1.4.1.2021.11.51.0'] : 0.0;
                $system = is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.52.0'] ?? null) ? (float) $ucdCpu['1.3.6.1.4.1.2021.11.52.0'] : 0.0;
                $idle = (float) $ucdCpu['1.3.6.1.4.1.2021.11.53.0'];
                $wait = is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.54.0'] ?? null) ? (float) $ucdCpu['1.3.6.1.4.1.2021.11.54.0'] : 0.0;
                $kernel = is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.55.0'] ?? null) ? (float) $ucdCpu['1.3.6.1.4.1.2021.11.55.0'] : 0.0;
                $irq = is_numeric($ucdCpu['1.3.6.1.4.1.2021.11.56.0'] ?? null) ? (float) $ucdCpu['1.3.6.1.4.1.2021.11.56.0'] : 0.0;

                $cpuBusyTicks = $user + $nice + $system + $wait + $kernel + $irq;
                $cpuTotalTicks = $cpuBusyTicks + $idle;

                if ($prevCounter && $prevCounter->cpu_total_ticks !== null && $prevCounter->cpu_busy_ticks !== null) {
                    $deltaTotal = $cpuTotalTicks - (float) $prevCounter->cpu_total_ticks;
                    $deltaBusy = $cpuBusyTicks - (float) $prevCounter->cpu_busy_ticks;
                    if ($deltaTotal > 0 && $deltaBusy >= 0 && $deltaBusy <= $deltaTotal) {
                        $cpuPercent = min(100, max(0, (int) round(($deltaBusy / $deltaTotal) * 100)));
                        $cpuResolved = true;
                    }
                }
            }
        } catch (Throwable) {
            // Optional OID
        }

        if (! $cpuResolved) {
            try {
                $cpus = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.25.3.3.1.2', $port, 1.2, 64);
                if (is_array($cpus) && ! empty($cpus)) {
                    $loads = array_filter($cpus, 'is_numeric');
                    if (! empty($loads)) {
                        $cpuPercent = min(100, max(0, (int) round(array_sum($loads) / count($loads))));
                    }
                }
            } catch (Throwable) {
                // Optional OID
            }
        }

        // 3. Memory %: Prefer UCD-SNMP-MIB (subtracts Linux/Synology Buffers & Page Cache so it matches DSM Resource Monitor),
        //    fallback to HOST-RESOURCES-MIB::hrStorageTable (also subtracting Buffers/Cache rows for Arista EOS).
        $memPercent = 0;
        $memResolved = false;
        try {
            $ucdMem = $this->snmp->get($ip, $community, [
                '1.3.6.1.4.1.2021.4.5.0',  // memTotalReal
                '1.3.6.1.4.1.2021.4.6.0',  // memAvailReal
                '1.3.6.1.4.1.2021.4.14.0', // memBuffer
                '1.3.6.1.4.1.2021.4.15.0', // memCached
            ], $port, 1.2);

            if (
                is_array($ucdMem) &&
                is_numeric($ucdMem['1.3.6.1.4.1.2021.4.5.0'] ?? null) &&
                is_numeric($ucdMem['1.3.6.1.4.1.2021.4.6.0'] ?? null)
            ) {
                $totalReal = (float) $ucdMem['1.3.6.1.4.1.2021.4.5.0'];
                $availReal = (float) $ucdMem['1.3.6.1.4.1.2021.4.6.0'];
                $buffer = is_numeric($ucdMem['1.3.6.1.4.1.2021.4.14.0'] ?? null) ? (float) $ucdMem['1.3.6.1.4.1.2021.4.14.0'] : 0.0;
                $cached = is_numeric($ucdMem['1.3.6.1.4.1.2021.4.15.0'] ?? null) ? (float) $ucdMem['1.3.6.1.4.1.2021.4.15.0'] : 0.0;

                if ($totalReal > 0) {
                    $realUsed = max(0.0, $totalReal - $availReal - $buffer - $cached);
                    $memPercent = min(100, max(0, (int) round(($realUsed / $totalReal) * 100)));
                    $memResolved = true;
                }
            }
        } catch (Throwable) {
            // Optional OID
        }

        if (! $memResolved) {
            try {
                $types = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.25.2.3.1.2', $port, 1.2, 64);
                if (is_array($types) && ! empty($types)) {
                    $descrs = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.25.2.3.1.3', $port, 1.2, 64) ?? [];
                    $sizes = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.25.2.3.1.5', $port, 1.2, 64) ?? [];
                    $useds = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.25.2.3.1.6', $port, 1.2, 64) ?? [];

                    $ramSize = 0.0;
                    $ramUsed = 0.0;
                    $reclaimableUsed = 0.0;

                    foreach ($types as $oid => $typeOid) {
                        $idx = $this->extractOidIndex($oid);
                        $descr = strtolower((string) ($descrs["1.3.6.1.2.1.25.2.3.1.3.{$idx}"] ?? ''));
                        $sz = (float) ($sizes["1.3.6.1.2.1.25.2.3.1.5.{$idx}"] ?? 0);
                        $us = max(0.0, (float) ($useds["1.3.6.1.2.1.25.2.3.1.6.{$idx}"] ?? 0));

                        $isBufferOrCache = str_contains($descr, 'buffer') || str_contains($descr, 'cache');
                        if ($isBufferOrCache) {
                            $reclaimableUsed += $us;

                            continue;
                        }

                        if (
                            is_string($typeOid) &&
                            str_ends_with($typeOid, '1.3.6.1.2.1.25.2.1.2') &&
                            ! str_contains($descr, 'shared') &&
                            ! str_contains($descr, 'swap') &&
                            $sz > 0
                        ) {
                            $ramSize += $sz;
                            $ramUsed += $us;
                        }
                    }

                    if ($ramSize > 0) {
                        $effectiveUsed = $ramUsed > $reclaimableUsed ? ($ramUsed - $reclaimableUsed) : $ramUsed;
                        $memPercent = min(100, max(0, (int) round(($effectiveUsed / $ramSize) * 100)));
                    }
                }
            } catch (Throwable) {
                // Optional OID
            }
        }

        // 4 & 5. Auto-discover ALL Interfaces + Per-Interface 64-bit Traffic Mbps
        $portsUp = 0;
        $portsTotal = 0;
        $trafficInMbps = 0.0;
        $trafficOutMbps = 0.0;
        $totalInOctets = 0.0;
        $totalOutOctets = 0.0;

        try {
            $ifDescrs = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.2.2.1.2', $port, 1.4, 128) ?? [];
            $ifNames = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.31.1.1.1.1', $port, 1.4, 128) ?? [];
            $ifAliases = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.31.1.1.1.18', $port, 1.4, 128) ?? [];
            $ifAdmin = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.2.2.1.7', $port, 1.4, 128) ?? [];
            $ifOper = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.2.2.1.8', $port, 1.4, 128) ?? [];
            $ifHighSpeed = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.31.1.1.1.15', $port, 1.4, 128) ?? [];

            $inCounters = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.31.1.1.1.6', $port, 1.4, 128);
            $outCounters = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.31.1.1.1.10', $port, 1.4, 128);

            $inPrefix = '1.3.6.1.2.1.31.1.1.1.6.';
            $outPrefix = '1.3.6.1.2.1.31.1.1.1.10.';

            if (! is_array($inCounters) || empty($inCounters)) {
                $inCounters = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.2.2.1.10', $port, 1.4, 128) ?? [];
                $inPrefix = '1.3.6.1.2.1.2.2.1.10.';
            }
            if (! is_array($outCounters) || empty($outCounters)) {
                $outCounters = $this->snmp->walk($ip, $community, '1.3.6.1.2.1.2.2.1.16', $port, 1.4, 128) ?? [];
                $outPrefix = '1.3.6.1.2.1.2.2.1.16.';
            }

            // Collect union of discovered ifIndex values
            $indices = [];
            foreach (array_keys($ifOper) as $oid) {
                $indices[(int) $this->extractOidIndex($oid)] = true;
            }
            foreach (array_keys($ifDescrs) as $oid) {
                $indices[(int) $this->extractOidIndex($oid)] = true;
            }
            foreach (array_keys($ifNames) as $oid) {
                $indices[(int) $this->extractOidIndex($oid)] = true;
            }
            ksort($indices);

            $existingMap = DeviceInterface::where('device_id', $device->id)
                ->get()
                ->keyBy('if_index');

            $snapshotBatch = [];
            $discoveredIndices = [];

            foreach (array_keys($indices) as $ifIdx) {
                if ($ifIdx <= 0) {
                    continue;
                }
                $discoveredIndices[] = $ifIdx;

                $name = trim((string) ($ifNames["1.3.6.1.2.1.31.1.1.1.1.{$ifIdx}"] ?? $ifDescrs["1.3.6.1.2.1.2.2.1.2.{$ifIdx}"] ?? "if-{$ifIdx}"));
                $alias = trim((string) ($ifAliases["1.3.6.1.2.1.31.1.1.1.18.{$ifIdx}"] ?? ''));
                $adminCode = (int) ($ifAdmin["1.3.6.1.2.1.2.2.1.7.{$ifIdx}"] ?? 1);
                $operCode = (int) ($ifOper["1.3.6.1.2.1.2.2.1.8.{$ifIdx}"] ?? 2);
                $speedMbps = max(0, (int) ($ifHighSpeed["1.3.6.1.2.1.31.1.1.1.15.{$ifIdx}"] ?? 0));

                $adminStatus = $adminCode === 1 ? 'up' : 'down';
                $operStatus = match ($operCode) {
                    1 => 'up',
                    6 => 'notPresent',
                    default => 'down',
                };

                $portsTotal++;
                if ($operStatus === 'up') {
                    $portsUp++;
                }

                $rawIn = $inCounters[$inPrefix.$ifIdx] ?? 0;
                $rawOut = $outCounters[$outPrefix.$ifIdx] ?? 0;
                $inOctets = is_numeric($rawIn) ? max(0.0, (float) $rawIn) : 0.0;
                $outOctets = is_numeric($rawOut) ? max(0.0, (float) $rawOut) : 0.0;

                $isLoopback = strtolower($name) === 'lo' || str_starts_with(strtolower($name), 'loopback');
                if (! $isLoopback) {
                    $totalInOctets += $inOctets;
                    $totalOutOctets += $outOctets;
                }

                $ifInMbps = 0.0;
                $ifOutMbps = 0.0;
                /** @var DeviceInterface|null $prevIf */
                $prevIf = $existingMap->get($ifIdx);
                if ($prevIf && $prevIf->polled_at) {
                    $elapsedSec = max(1.0, (float) abs($now->getTimestamp() - $prevIf->polled_at->getTimestamp()));
                    $dIn = $inOctets - (float) $prevIf->last_in_octets;
                    $dOut = $outOctets - (float) $prevIf->last_out_octets;
                    if ($dIn > 0) {
                        $ifInMbps = round(($dIn * 8.0) / ($elapsedSec * 1_000_000), 2);
                    }
                    if ($dOut > 0) {
                        $ifOutMbps = round(($dOut * 8.0) / ($elapsedSec * 1_000_000), 2);
                    }
                }

                if (! $isLoopback) {
                    $trafficInMbps += $ifInMbps;
                    $trafficOutMbps += $ifOutMbps;
                }

                DeviceInterface::updateOrCreate(
                    ['device_id' => $device->id, 'if_index' => $ifIdx],
                    [
                        'name' => mb_substr($name, 0, 160),
                        'alias' => $alias !== '' ? mb_substr($alias, 0, 255) : null,
                        'admin_status' => $adminStatus,
                        'oper_status' => $operStatus,
                        'speed_mbps' => $speedMbps,
                        'last_in_octets' => sprintf('%.0f', $inOctets),
                        'last_out_octets' => sprintf('%.0f', $outOctets),
                        'in_mbps' => $ifInMbps,
                        'out_mbps' => $ifOutMbps,
                        'polled_at' => $now,
                    ]
                );

                // Record historical time-series for active interfaces (or any port with traffic)
                if ($operStatus === 'up' || $ifInMbps > 0 || $ifOutMbps > 0) {
                    $snapshotBatch[] = [
                        'device_id' => $device->id,
                        'if_index' => $ifIdx,
                        'oper_status' => $operStatus,
                        'in_mbps' => $ifInMbps,
                        'out_mbps' => $ifOutMbps,
                        'polled_at' => $now,
                    ];
                }
            }

            if (! empty($snapshotBatch)) {
                DeviceInterfaceSnapshot::insert($snapshotBatch);
            }

            if (! empty($discoveredIndices)) {
                DeviceInterface::where('device_id', $device->id)
                    ->whereNotIn('if_index', $discoveredIndices)
                    ->delete();
            }

            $trafficInMbps = round($trafficInMbps, 2);
            $trafficOutMbps = round($trafficOutMbps, 2);
        } catch (Throwable) {
            // Optional OID
        }

        // Persist aggregate octets + raw CPU ticks for next poll delta
        DeviceInterfaceCounter::updateOrCreate(
            ['device_id' => $device->id],
            [
                'total_in_octets' => sprintf('%.0f', $totalInOctets),
                'total_out_octets' => sprintf('%.0f', $totalOutOctets),
                'cpu_busy_ticks' => $cpuBusyTicks !== null ? sprintf('%.0f', $cpuBusyTicks) : null,
                'cpu_total_ticks' => $cpuTotalTicks !== null ? sprintf('%.0f', $cpuTotalTicks) : null,
                'polled_at' => $now,
            ]
        );

        return [
            'snmp_status' => 'ok',
            'os' => $osLabel ?: null,
            'uptime_text' => $uptimeText,
            'cpu_percent' => $cpuPercent,
            'mem_percent' => $memPercent,
            'ports_up' => $portsUp,
            'ports_total' => $portsTotal,
            'traffic_in_mbps' => $trafficInMbps,
            'traffic_out_mbps' => $trafficOutMbps,
        ];
    }

    /**
     * @param  array{up: bool, ping_ms: ?float}  $probe
     * @return array<string, mixed>
     */
    private function recordProbeAndEvaluate(
        Device $device,
        string $ip,
        array $probe,
        PollerSetting $settings,
        Carbon $now,
        bool $immediateDown
    ): array {
        $isReachable = (bool) $probe['up'];
        $pingMs = $probe['ping_ms'];
        $threshold = max(1, (int) ($settings->down_threshold_count ?: 2));

        $snmpStatus = 'unmapped';
        $os = null;
        $uptimeText = $device->uptime_text;
        $cpuPercent = 0;
        $memPercent = 0;
        $portsUp = 0;
        $portsTotal = 0;
        $trafficInMbps = 0.0;
        $trafficOutMbps = 0.0;

        if ($isReachable) {
            $newStatus = 'up';
            $failures = 0;

            if ($device->monitor_mode === 'icmp_snmp') {
                $tel = $this->collectSnmpTelemetry($device, $ip, $settings, $now);
                $snmpStatus = $tel['snmp_status'];
                $os = $tel['os'];
                $uptimeText = $tel['uptime_text'] ?? ($device->uptime_text ?: 'Online');
                $cpuPercent = $tel['cpu_percent'];
                $memPercent = $tel['mem_percent'];
                $portsUp = $tel['ports_up'];
                $portsTotal = $tel['ports_total'];
                $trafficInMbps = $tel['traffic_in_mbps'];
                $trafficOutMbps = $tel['traffic_out_mbps'];
            } else {
                $snmpStatus = 'unmapped';
                $os = $device->monitor_mode === 'tcp'
                    ? "TCP:{$device->tcp_port}"
                    : 'ICMP Ping';
                $uptimeText = $device->uptime_text && $device->uptime_text !== 'Down'
                    ? $device->uptime_text
                    : 'Online';
            }
        } else {
            $failures = (int) $device->consecutive_failures + 1;
            $newStatus = ($immediateDown || $failures >= $threshold) ? 'down' : ($device->status === 'up' ? 'up' : 'down');
            $snmpStatus = 'timeout';
            if ($newStatus === 'down') {
                $uptimeText = 'Down';
            }
        }

        $device->update([
            'status' => $newStatus,
            'consecutive_failures' => $failures,
            'last_polled_at' => $now,
            'uptime_text' => $uptimeText,
        ]);

        DeviceTelemetrySnapshot::create([
            'device_id' => $device->id,
            'os' => $os,
            'snmp_status' => $snmpStatus,
            'ping_ms' => $isReachable ? $pingMs : null,
            'cpu_percent' => $cpuPercent,
            'mem_percent' => $memPercent,
            'ports_up' => $portsUp,
            'ports_total' => $portsTotal,
            'traffic_in_mbps' => $trafficInMbps,
            'traffic_out_mbps' => $trafficOutMbps,
            'polled_at' => $now,
        ]);

        // Evaluate Native Alert Rules (Auto-Trigger & Auto-Resolve)
        $alertsOpened = 0;
        $alertsResolved = 0;

        // 1. Device Down rule
        if ($newStatus === 'down') {
            $alertsOpened += $this->openAlertIfNeeded(
                $device,
                'down',
                'critical',
                'Device Unreachable',
                "{$device->name} ({$ip}) failed reachability check ({$failures} consecutive failure(s)).",
                $settings
            );
        } else {
            $alertsResolved += $this->resolveAlertIfOpen($device, 'down', $settings);
        }

        // 2. High Latency rule (only when up)
        $latWarn = (int) ($settings->latency_warn_ms ?: 100);
        if ($newStatus === 'up' && $pingMs !== null && $pingMs >= $latWarn) {
            $alertsOpened += $this->openAlertIfNeeded(
                $device,
                'high_latency',
                'warning',
                'High Latency',
                "Ping latency {$pingMs} ms exceeded threshold ({$latWarn} ms).",
                $settings
            );
        } else {
            $alertsResolved += $this->resolveAlertIfOpen($device, 'high_latency', $settings);
        }

        // 3. SNMP Timeout rule (when up + icmp_snmp mode)
        if ($newStatus === 'up' && $device->monitor_mode === 'icmp_snmp' && $snmpStatus === 'timeout') {
            $alertsOpened += $this->openAlertIfNeeded(
                $device,
                'snmp_timeout',
                'warning',
                'SNMP Timeout',
                "Device {$device->name} ({$ip}) responds to ICMP but SNMPv2c UDP/{$device->snmp_port} timed out.",
                $settings
            );
        } else {
            $alertsResolved += $this->resolveAlertIfOpen($device, 'snmp_timeout', $settings);
        }

        // 4. High CPU rule
        $cpuWarn = (int) ($settings->cpu_warn_percent ?: 80);
        $cpuCrit = (int) ($settings->cpu_crit_percent ?: 95);
        if ($newStatus === 'up' && $snmpStatus === 'ok' && $cpuPercent >= $cpuWarn) {
            $sev = $cpuPercent >= $cpuCrit ? 'critical' : 'warning';
            $alertsOpened += $this->openAlertIfNeeded(
                $device,
                'high_cpu',
                $sev,
                'High CPU Utilization',
                "CPU usage at {$cpuPercent}% (threshold {$cpuWarn}%).",
                $settings
            );
        } else {
            $alertsResolved += $this->resolveAlertIfOpen($device, 'high_cpu', $settings);
        }

        // 5. High Memory rule
        $memWarn = (int) ($settings->mem_warn_percent ?: 80);
        $memCrit = (int) ($settings->mem_crit_percent ?: 95);
        if ($newStatus === 'up' && $snmpStatus === 'ok' && $memPercent >= $memWarn) {
            $sev = $memPercent >= $memCrit ? 'critical' : 'warning';
            $alertsOpened += $this->openAlertIfNeeded(
                $device,
                'high_mem',
                $sev,
                'High Memory Utilization',
                "Memory usage at {$memPercent}% (threshold {$memWarn}%).",
                $settings
            );
        } else {
            $alertsResolved += $this->resolveAlertIfOpen($device, 'high_mem', $settings);
        }

        return [
            'status' => $newStatus,
            'ping_ms' => $pingMs,
            'snmp_status' => $snmpStatus,
            'os' => $os,
            'uptime_text' => $uptimeText,
            'cpu_percent' => $cpuPercent,
            'mem_percent' => $memPercent,
            'ports_up' => $portsUp,
            'ports_total' => $portsTotal,
            'traffic_in_mbps' => $trafficInMbps,
            'traffic_out_mbps' => $trafficOutMbps,
            'alerts_opened' => $alertsOpened,
            'alerts_resolved' => $alertsResolved,
        ];
    }

    private function openAlertIfNeeded(
        Device $device,
        string $ruleKey,
        string $severity,
        string $ruleTitle,
        string $message,
        PollerSetting $settings
    ): int {
        $alertKey = "device:{$device->id}:{$ruleKey}";
        $existing = LibreNmsAlert::where('device_id', $device->id)
            ->where('alert_key', $alertKey)
            ->whereNull('resolved_at')
            ->first();

        if ($existing) {
            $existing->update([
                'severity' => $severity,
                'message' => $message,
            ]);

            return 0;
        }

        $alert = LibreNmsAlert::create([
            'device_id' => $device->id,
            'alert_key' => $alertKey,
            'severity' => $severity,
            'rule' => $ruleTitle,
            'message' => $message,
            'acknowledged' => false,
            'triggered_at' => now(),
        ]);

        try {
            $this->notifier->notifyAlertTriggered($alert, $device, $settings);
        } catch (Throwable $e) {
            Log::warning('Failed to dispatch alert notification', ['error' => $e->getMessage()]);
        }

        return 1;
    }

    private function resolveAlertIfOpen(Device $device, string $ruleKey, PollerSetting $settings): int
    {
        $alertKey = "device:{$device->id}:{$ruleKey}";
        $openAlerts = LibreNmsAlert::where('device_id', $device->id)
            ->where('alert_key', $alertKey)
            ->whereNull('resolved_at')
            ->get();

        if ($openAlerts->isEmpty()) {
            return 0;
        }

        foreach ($openAlerts as $alert) {
            $alert->update(['resolved_at' => now()]);
            try {
                $this->notifier->notifyAlertResolved($alert, $device, $settings);
            } catch (Throwable $e) {
                Log::warning('Failed to dispatch recovery notification', ['error' => $e->getMessage()]);
            }
        }

        return $openAlerts->count();
    }

    private function extractOidIndex(string $oid): string
    {
        $pos = strrpos($oid, '.');

        return $pos !== false ? substr($oid, $pos + 1) : $oid;
    }

    private function stripCidrMask(string $ip): string
    {
        return trim(explode('/', $ip, 2)[0]);
    }

    private function shortenSysDescr(string $descr): string
    {
        if ($descr === '') {
            return '';
        }
        $firstLine = trim(preg_split('/\r\n|\r|\n/', $descr)[0] ?? $descr);

        return mb_substr($firstLine, 0, 90);
    }

    private function formatUptime(int $seconds): string
    {
        $days = intdiv($seconds, 86400);
        $hours = intdiv($seconds % 86400, 3600);
        $minutes = intdiv($seconds % 3600, 60);

        return sprintf('%dd %02dh %02dm', $days, $hours, $minutes);
    }
}
