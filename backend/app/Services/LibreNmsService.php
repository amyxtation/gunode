<?php

namespace App\Services;

use App\Models\Device;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\LibreNmsAlert;
use App\Models\PollerSetting;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class LibreNmsService
{
    /**
     * Resolve effective poller configuration (DB setting overrides .env fallback).
     *
     * @return array{
     *     raw_base_url: string,
     *     api_base_url: string,
     *     token: string,
     *     timeout: int,
     *     verify_ssl: bool,
     *     sync_interval_minutes: int,
     *     configured: bool,
     *     masked_token: string,
     *     setting: ?PollerSetting
     * }
     */
    public function resolveConfig(
        ?string $overrideBaseUrl = null,
        ?string $overrideToken = null,
        ?bool $overrideVerifySsl = null,
    ): array {
        $setting = PollerSetting::current();

        $rawBaseUrl = $overrideBaseUrl !== null && trim($overrideBaseUrl) !== ''
            ? trim($overrideBaseUrl)
            : ($setting?->base_url ?: (string) config('services.librenms.base_url', ''));

        $token = $overrideToken !== null && trim($overrideToken) !== ''
            ? trim($overrideToken)
            : ($setting && ! empty($setting->api_token_encrypted)
                ? $setting->decryptedToken()
                : (string) config('services.librenms.api_token', ''));

        $verifySsl = $overrideVerifySsl ?? ($setting ? (bool) $setting->verify_ssl : true);
        $timeout = (int) config('services.librenms.timeout', 10);
        $interval = $setting ? (int) $setting->sync_interval_minutes : 2;

        $maskedToken = 'Not configured';
        if ($token !== '') {
            $tail = strlen($token) >= 4 ? substr($token, -4) : $token;
            $maskedToken = '••••••••••••'.$tail;
        }

        return [
            'raw_base_url' => rtrim($rawBaseUrl, '/'),
            'api_base_url' => PollerSetting::normalizeApiBaseUrl($rawBaseUrl),
            'token' => $token,
            'timeout' => $timeout,
            'verify_ssl' => $verifySsl,
            'sync_interval_minutes' => $interval,
            'configured' => $rawBaseUrl !== '' && $token !== '',
            'masked_token' => $maskedToken,
            'setting' => $setting,
        ];
    }

    /**
     * Test connectivity and authentication against the monitoring poller API.
     *
     * @return array{
     *     ok: bool,
     *     api_base_url: string,
     *     remote_devices: int,
     *     message: string
     * }
     */
    public function testConnection(
        ?string $overrideBaseUrl = null,
        ?string $overrideToken = null,
        ?bool $overrideVerifySsl = null,
    ): array {
        $cfg = $this->resolveConfig($overrideBaseUrl, $overrideToken, $overrideVerifySsl);

        if ($cfg['api_base_url'] === '') {
            return [
                'ok' => false,
                'api_base_url' => '',
                'remote_devices' => 0,
                'message' => 'API Base URL is not configured.',
            ];
        }

        if ($cfg['token'] === '') {
            return [
                'ok' => false,
                'api_base_url' => $cfg['api_base_url'],
                'remote_devices' => 0,
                'message' => 'API Token is empty. Enter your token and save settings first.',
            ];
        }

        try {
            $response = $this->httpClient($cfg['token'], $cfg['timeout'], $cfg['verify_ssl'])
                ->get("{$cfg['api_base_url']}/devices");

            if (! $response->successful()) {
                $status = $response->status();
                $detail = match ($status) {
                    401, 403 => "Authentication failed (HTTP {$status}). Check your API token.",
                    404 => "Endpoint not found (HTTP 404) at {$cfg['api_base_url']}/devices. Verify the server URL.",
                    default => "Poller API returned HTTP {$status}.",
                };

                return [
                    'ok' => false,
                    'api_base_url' => $cfg['api_base_url'],
                    'remote_devices' => 0,
                    'message' => $detail,
                ];
            }

            $payload = $response->json();
            $remoteDevices = is_array($payload['devices'] ?? null) ? $payload['devices'] : [];
            $count = count($remoteDevices);

            return [
                'ok' => true,
                'api_base_url' => $cfg['api_base_url'],
                'remote_devices' => $count,
                'message' => "Connected to poller ({$count} devices available).",
            ];
        } catch (ConnectionException $e) {
            Log::warning('Poller test connection timeout/error', [
                'url' => $cfg['api_base_url'],
                'error' => $e->getMessage(),
            ]);

            return [
                'ok' => false,
                'api_base_url' => $cfg['api_base_url'],
                'remote_devices' => 0,
                'message' => "Cannot reach poller at {$cfg['api_base_url']} (connection timeout/refused).",
            ];
        } catch (Throwable $e) {
            Log::error('Poller test connection unexpected error', [
                'error' => $e->getMessage(),
            ]);

            return [
                'ok' => false,
                'api_base_url' => $cfg['api_base_url'],
                'remote_devices' => 0,
                'message' => 'Unexpected error while testing poller connection.',
            ];
        }
    }

    /**
     * Sync device status, telemetry snapshots, and active alerts from the poller API.
     *
     * @return array{
     *     ok: bool,
     *     synced: int,
     *     up: int,
     *     down: int,
     *     unmatched: int,
     *     remote_total: int,
     *     message: string
     * }
     */
    public function syncDevices(): array
    {
        $cfg = $this->resolveConfig();
        $apiBaseUrl = $cfg['api_base_url'];
        $token = $cfg['token'];

        if ($apiBaseUrl === '') {
            return $this->recordSyncResult($cfg['setting'], [
                'ok' => false,
                'synced' => 0,
                'up' => 0,
                'down' => 0,
                'unmatched' => 0,
                'remote_total' => 0,
                'message' => 'Poller API Base URL is not configured.',
            ]);
        }

        try {
            $client = $this->httpClient($token, $cfg['timeout'], $cfg['verify_ssl']);
            $response = $client->get("{$apiBaseUrl}/devices");

            if (! $response->successful()) {
                $status = $response->status();
                Log::warning('Poller sync received non-2xx response', [
                    'url' => $apiBaseUrl,
                    'status' => $status,
                ]);

                $msg = match ($status) {
                    401, 403 => "Authentication failed (HTTP {$status}). Check your API token in Settings.",
                    404 => "API endpoint not found (HTTP 404) at {$apiBaseUrl}/devices.",
                    default => "Poller API returned HTTP {$status}.",
                };

                return $this->recordSyncResult($cfg['setting'], [
                    'ok' => false,
                    'synced' => 0,
                    'up' => 0,
                    'down' => 0,
                    'unmatched' => 0,
                    'remote_total' => 0,
                    'message' => $msg,
                ]);
            }

            $payload = $response->json();
            $remoteDevices = is_array($payload['devices'] ?? null) ? $payload['devices'] : [];

            $allDevices = Device::all();
            $byRemoteId = $allDevices
                ->filter(fn (Device $d) => $d->librenms_device_id !== null)
                ->keyBy('librenms_device_id');

            $byIp = $allDevices
                ->filter(fn (Device $d) => ! empty($d->primary_ip))
                ->keyBy(fn (Device $d) => $this->stripCidrMask((string) $d->primary_ip));

            $synced = 0;
            $up = 0;
            $down = 0;
            $unmatched = 0;
            $now = now();
            $matchedByRemoteId = [];

            foreach ($remoteDevices as $remote) {
                $remoteId = isset($remote['device_id']) ? (int) $remote['device_id'] : null;
                $remoteIp = isset($remote['ip']) ? $this->stripCidrMask((string) $remote['ip']) : '';
                $remoteHost = isset($remote['hostname']) ? $this->stripCidrMask((string) $remote['hostname']) : '';

                /** @var ?Device $device */
                $device = null;
                if ($remoteId !== null && $byRemoteId->has($remoteId)) {
                    $device = $byRemoteId->get($remoteId);
                } elseif ($remoteIp !== '' && $byIp->has($remoteIp)) {
                    $device = $byIp->get($remoteIp);
                } elseif ($remoteHost !== '' && $byIp->has($remoteHost)) {
                    $device = $byIp->get($remoteHost);
                }

                if (! $device) {
                    $unmatched++;
                    continue;
                }

                // Backfill external poller device_id if matched via IP/hostname
                $isUp = isset($remote['status']) && (int) $remote['status'] === 1;
                $newStatus = $isUp ? 'up' : 'down';

                $uptimeSeconds = isset($remote['uptime']) ? (int) $remote['uptime'] : null;
                $uptimeText = $isUp
                    ? ($uptimeSeconds !== null && $uptimeSeconds > 0
                        ? $this->formatUptime($uptimeSeconds)
                        : ($device->uptime_text ?? 'Online'))
                    : 'Down';

                $updateFields = [
                    'status' => $newStatus,
                    'last_polled_at' => $now,
                    'uptime_text' => $uptimeText,
                ];
                if ($remoteId !== null && $device->librenms_device_id !== $remoteId) {
                    $updateFields['librenms_device_id'] = $remoteId;
                }
                $device->update($updateFields);

                if ($remoteId !== null) {
                    $matchedByRemoteId[$remoteId] = $device;
                }

                $cpuPercent = $isUp && isset($remote['cpu_percent'])
                    ? min(100, max(0, (int) $remote['cpu_percent']))
                    : null;
                $memPercent = $isUp && isset($remote['mem_percent'])
                    ? min(100, max(0, (int) $remote['mem_percent']))
                    : null;
                $portsUp = $isUp && isset($remote['ports_up']) ? (int) $remote['ports_up'] : null;
                $portsTotal = isset($remote['ports_total']) ? (int) $remote['ports_total'] : null;
                $trafficIn = $isUp && isset($remote['traffic_in_mbps'])
                    ? round((float) $remote['traffic_in_mbps'], 2)
                    : null;
                $trafficOut = $isUp && isset($remote['traffic_out_mbps'])
                    ? round((float) $remote['traffic_out_mbps'], 2)
                    : null;

                // Fetch real per-device CPU, Memory & Port Traffic when talking to a real LibreNMS server
                if ($isUp && $remoteId !== null && isset($remote['hostname'])) {
                    if ($cpuPercent === null) {
                        $cpuPercent = $this->fetchHealthAverage($client, $apiBaseUrl, $remoteId, 'processor');
                    }
                    if ($memPercent === null) {
                        $memPercent = $this->fetchHealthAverage($client, $apiBaseUrl, $remoteId, 'mempool');
                    }
                    if ($portsUp === null || $portsTotal === null || $trafficIn === null || $trafficOut === null) {
                        $portStats = $this->fetchPortStats($client, $apiBaseUrl, $remoteId);
                        $portsUp ??= $portStats['ports_up'];
                        $portsTotal ??= $portStats['ports_total'];
                        $trafficIn ??= $portStats['traffic_in_mbps'];
                        $trafficOut ??= $portStats['traffic_out_mbps'];
                    }
                }

                $pingMs = null;
                if ($isUp) {
                    if (isset($remote['last_ping_timetaken']) && is_numeric($remote['last_ping_timetaken'])) {
                        $pingMs = round((float) $remote['last_ping_timetaken'], 2);
                    } elseif (isset($remote['last_polled_timetaken']) && is_numeric($remote['last_polled_timetaken'])) {
                        $pingMs = round((float) $remote['last_polled_timetaken'], 2);
                    }
                }

                DeviceTelemetrySnapshot::create([
                    'device_id' => $device->id,
                    'os' => $remote['os'] ?? ($remote['version'] ?? null),
                    'snmp_status' => $isUp ? 'ok' : 'timeout',
                    'ping_ms' => $pingMs,
                    'cpu_percent' => $cpuPercent ?? 0,
                    'mem_percent' => $memPercent ?? 0,
                    'ports_up' => $portsUp ?? 0,
                    'ports_total' => $portsTotal ?? 0,
                    'traffic_in_mbps' => $trafficIn ?? 0,
                    'traffic_out_mbps' => $trafficOut ?? 0,
                    'polled_at' => $now,
                ]);

                $synced++;
                if ($isUp) {
                    $up++;
                } else {
                    $down++;
                }
            }

            // Sync active alerts for matched devices (best-effort)
            if (! empty($matchedByRemoteId)) {
                $this->syncActiveAlerts($client, $apiBaseUrl, $matchedByRemoteId, $now);
            }

            $remoteTotal = count($remoteDevices);
            $summary = $synced > 0
                ? "Sync complete ({$synced} devices updated: {$up} up, {$down} down; {$remoteTotal} total on poller)."
                : "Connected to poller ({$remoteTotal} devices found, 0 matched in Gunode inventory yet).";

            return $this->recordSyncResult($cfg['setting'], [
                'ok' => true,
                'synced' => $synced,
                'up' => $up,
                'down' => $down,
                'unmatched' => $unmatched,
                'remote_total' => $remoteTotal,
                'message' => $summary,
            ]);
        } catch (ConnectionException $e) {
            Log::warning('Poller sync connection timeout/error', [
                'url' => $apiBaseUrl,
                'error' => $e->getMessage(),
            ]);

            return $this->recordSyncResult($cfg['setting'], [
                'ok' => false,
                'synced' => 0,
                'up' => 0,
                'down' => 0,
                'unmatched' => 0,
                'remote_total' => 0,
                'message' => "Cannot reach poller at {$apiBaseUrl} (timeout/connection error).",
            ]);
        } catch (Throwable $e) {
            Log::error('Poller sync unexpected error', [
                'error' => $e->getMessage(),
            ]);

            return $this->recordSyncResult($cfg['setting'], [
                'ok' => false,
                'synced' => 0,
                'up' => 0,
                'down' => 0,
                'unmatched' => 0,
                'remote_total' => 0,
                'message' => 'Unexpected error occurred during monitoring sync.',
            ]);
        }
    }

    private function httpClient(string $token, int $timeout, bool $verifySsl): PendingRequest
    {
        $client = Http::withHeaders([
            'X-Auth-Token' => $token,
            'Accept' => 'application/json',
        ])->timeout($timeout);

        if (! $verifySsl) {
            $client = $client->withoutVerifying();
        }

        return $client;
    }

    private function fetchHealthAverage(PendingRequest $client, string $apiBaseUrl, int $remoteId, string $metric): int
    {
        try {
            $res = $client->timeout(5)->get("{$apiBaseUrl}/devices/{$remoteId}/health/{$metric}");
            if (! $res->successful()) {
                return 0;
            }
            $graphs = $res->json('graphs');
            if (! is_array($graphs) || empty($graphs)) {
                return 0;
            }
            $values = [];
            foreach ($graphs as $g) {
                if (isset($g['sensor_current']) && is_numeric($g['sensor_current'])) {
                    $values[] = (float) $g['sensor_current'];
                }
            }
            if (empty($values)) {
                return 0;
            }

            return min(100, max(0, (int) round(array_sum($values) / count($values))));
        } catch (Throwable) {
            return 0;
        }
    }

    /**
     * @return array{ports_up: int, ports_total: int, traffic_in_mbps: float, traffic_out_mbps: float}
     */
    private function fetchPortStats(PendingRequest $client, string $apiBaseUrl, int $remoteId): array
    {
        try {
            $res = $client->timeout(5)->get("{$apiBaseUrl}/devices/{$remoteId}/ports", [
                'columns' => 'ifOperStatus,ifInOctets_rate,ifOutOctets_rate',
            ]);
            if (! $res->successful()) {
                return ['ports_up' => 0, 'ports_total' => 0, 'traffic_in_mbps' => 0.0, 'traffic_out_mbps' => 0.0];
            }

            $ports = $res->json('ports');
            if (! is_array($ports)) {
                return ['ports_up' => 0, 'ports_total' => 0, 'traffic_in_mbps' => 0.0, 'traffic_out_mbps' => 0.0];
            }

            $total = count($ports);
            $up = 0;
            $inBps = 0.0;
            $outBps = 0.0;

            foreach ($ports as $p) {
                if (strtolower((string) ($p['ifOperStatus'] ?? '')) === 'up') {
                    $up++;
                }
                if (isset($p['ifInOctets_rate']) && is_numeric($p['ifInOctets_rate'])) {
                    $inBps += max(0.0, (float) $p['ifInOctets_rate']) * 8.0;
                }
                if (isset($p['ifOutOctets_rate']) && is_numeric($p['ifOutOctets_rate'])) {
                    $outBps += max(0.0, (float) $p['ifOutOctets_rate']) * 8.0;
                }
            }

            return [
                'ports_up' => $up,
                'ports_total' => $total,
                'traffic_in_mbps' => round($inBps / 1_000_000, 2),
                'traffic_out_mbps' => round($outBps / 1_000_000, 2),
            ];
        } catch (Throwable) {
            return ['ports_up' => 0, 'ports_total' => 0, 'traffic_in_mbps' => 0.0, 'traffic_out_mbps' => 0.0];
        }
    }

    /**
     * @param  array<int, Device>  $matchedByRemoteId
     */
    private function syncActiveAlerts(PendingRequest $client, string $apiBaseUrl, array $matchedByRemoteId, mixed $now): void
    {
        try {
            $res = $client->timeout(5)->get("{$apiBaseUrl}/alerts", ['state' => 1]);
            if (! $res->successful()) {
                return;
            }
            $remoteAlerts = $res->json('alerts');
            if (! is_array($remoteAlerts)) {
                return;
            }

            $activeExternalIds = [];
            foreach ($remoteAlerts as $ra) {
                $remoteDevId = isset($ra['device_id']) ? (int) $ra['device_id'] : null;
                if ($remoteDevId === null || ! isset($matchedByRemoteId[$remoteDevId])) {
                    continue;
                }
                $extId = isset($ra['id']) ? (string) $ra['id'] : null;
                if ($extId === null) {
                    continue;
                }

                $activeExternalIds[] = $extId;
                $rawSev = strtolower((string) ($ra['severity'] ?? 'warning'));
                $severity = in_array($rawSev, ['critical', 'warning', 'info'], true) ? $rawSev : 'warning';

                LibreNmsAlert::updateOrCreate(
                    ['external_alert_id' => $extId],
                    [
                        'device_id' => $matchedByRemoteId[$remoteDevId]->id,
                        'severity' => $severity,
                        'rule' => (string) ($ra['name'] ?? ($ra['rule'] ?? 'Poller Alert')),
                        'message' => (string) ($ra['note'] ?? ($ra['name'] ?? 'Active monitoring alert')),
                        'triggered_at' => $ra['timestamp'] ?? $now,
                        'resolved_at' => null,
                    ]
                );
            }

            // Mark alerts that are no longer active on the poller as resolved
            $deviceIds = array_map(fn (Device $d) => $d->id, $matchedByRemoteId);
            $resolveQuery = LibreNmsAlert::whereIn('device_id', $deviceIds)
                ->whereNotNull('external_alert_id')
                ->whereNull('resolved_at');
            if (! empty($activeExternalIds)) {
                $resolveQuery->whereNotIn('external_alert_id', $activeExternalIds);
            }
            $resolveQuery->update(['resolved_at' => $now]);
        } catch (Throwable) {
            // Best-effort alert mirroring
        }
    }

    /**
     * @param  array<string, mixed>  $result
     * @return array<string, mixed>
     */
    private function recordSyncResult(?PollerSetting $setting, array $result): array
    {
        if ($setting) {
            $setting->update([
                'last_sync_at' => now(),
                'last_sync_ok' => (bool) ($result['ok'] ?? false),
                'last_sync_message' => (string) ($result['message'] ?? ''),
            ]);
        }

        return $result;
    }

    private function stripCidrMask(string $ip): string
    {
        return trim(explode('/', $ip, 2)[0]);
    }

    private function formatUptime(int $seconds): string
    {
        $days = intdiv($seconds, 86400);
        $hours = intdiv($seconds % 86400, 3600);
        $minutes = intdiv($seconds % 3600, 60);

        return sprintf('%dd %02dh %02dm', $days, $hours, $minutes);
    }
}
