<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Site;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\Process\Process;

class SiteController extends Controller
{
    public function index(): JsonResponse
    {
        $sites = Site::withCount([
            'devices as total_devices',
            'devices as online_devices' => fn ($q) => $q->where('status', 'up'),
            'devices as offline_devices' => fn ($q) => $q->where('status', 'down'),
            'subnets as total_subnets',
        ])->orderBy('code')->get();

        return response()->json(['data' => $sites]);
    }

    public function show(Site $site): JsonResponse
    {
        $site->load(['devices', 'subnets', 'topologies']);

        return response()->json(['data' => $site]);
    }

    private const CIDR_REGEX = '/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:3[0-2]|[12]?\d)$/';

    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'code' => ['required', 'string', 'max:50', 'unique:sites,code'],
            'address' => ['nullable', 'string'],
            'description' => ['nullable', 'string'],
            'network_provider' => ['nullable', 'string', 'max:255'],
            'bandwidth_mbps' => ['nullable', 'numeric', 'min:0'],
            'bandwidth_type' => ['nullable', Rule::in(['Broadband', 'Dedicated', 'Local Loop'])],
            'gateway_ip' => ['nullable', 'ipv4'],
            'gateway_status' => ['nullable', Rule::in(['online', 'timeout', 'unknown'])],
            'public_ip' => ['nullable', 'string', 'max:43', 'regex:'.self::CIDR_REGEX],
            'providers' => ['nullable', 'array', 'max:10'],
            'providers.*.name' => ['nullable', 'string', 'max:255'],
            'providers.*.bandwidth_mbps' => ['nullable', 'numeric', 'min:0'],
            'providers.*.bandwidth_type' => ['nullable', Rule::in(['Broadband', 'Dedicated', 'Local Loop'])],
            'providers.*.gateway_ip' => ['nullable', 'ipv4'],
            'providers.*.gateway_status' => ['nullable', Rule::in(['online', 'timeout', 'unknown'])],
            'providers.*.latency_ms' => ['nullable', 'numeric', 'min:0'],
            'providers.*.public_ip' => ['nullable', 'string', 'max:43', 'regex:'.self::CIDR_REGEX],
            'uplink_status' => ['nullable', Rule::in(['online', 'degraded', 'offline'])],
            'uplink_label' => ['nullable', 'string', 'max:255'],
            'latency_ms' => ['nullable', 'numeric', 'min:0'],
        ], [
            'public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
            'providers.*.public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
        ]);

        $payload = $this->applyProviderPayload($validated, null);
        $payload['code'] = strtoupper(trim($payload['code']));

        $site = Site::create($payload);

        $audit->record($request->user(), 'create_site', 'Site', $site->id, "{$site->name} ({$site->code})", $request);

        return response()->json(['data' => $site], 201);
    }

    public function update(Request $request, Site $site, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'code' => ['sometimes', 'required', 'string', 'max:50', Rule::unique('sites', 'code')->ignore($site->id)],
            'address' => ['nullable', 'string'],
            'description' => ['nullable', 'string'],
            'network_provider' => ['nullable', 'string', 'max:255'],
            'bandwidth_mbps' => ['nullable', 'numeric', 'min:0'],
            'bandwidth_type' => ['nullable', Rule::in(['Broadband', 'Dedicated', 'Local Loop'])],
            'gateway_ip' => ['nullable', 'ipv4'],
            'gateway_status' => ['nullable', Rule::in(['online', 'timeout', 'unknown'])],
            'public_ip' => ['nullable', 'string', 'max:43', 'regex:'.self::CIDR_REGEX],
            'providers' => ['nullable', 'array', 'max:10'],
            'providers.*.name' => ['nullable', 'string', 'max:255'],
            'providers.*.bandwidth_mbps' => ['nullable', 'numeric', 'min:0'],
            'providers.*.bandwidth_type' => ['nullable', Rule::in(['Broadband', 'Dedicated', 'Local Loop'])],
            'providers.*.gateway_ip' => ['nullable', 'ipv4'],
            'providers.*.gateway_status' => ['nullable', Rule::in(['online', 'timeout', 'unknown'])],
            'providers.*.latency_ms' => ['nullable', 'numeric', 'min:0'],
            'providers.*.public_ip' => ['nullable', 'string', 'max:43', 'regex:'.self::CIDR_REGEX],
            'uplink_status' => ['nullable', Rule::in(['online', 'degraded', 'offline'])],
            'uplink_label' => ['nullable', 'string', 'max:255'],
            'latency_ms' => ['nullable', 'numeric', 'min:0'],
        ], [
            'public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
            'providers.*.public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
        ]);

        $payload = $this->applyProviderPayload($validated, $site);

        if (isset($payload['code'])) {
            $payload['code'] = strtoupper(trim($payload['code']));
        }

        $site->update($payload);

        $audit->record($request->user(), 'update_site', 'Site', $site->id, "{$site->name} ({$site->code})", $request);

        return response()->json(['data' => $site->fresh()]);
    }

    public function destroy(Request $request, Site $site, AuditLogger $audit): JsonResponse
    {
        $label = "{$site->name} ({$site->code})";
        $id = $site->id;
        $site->delete();

        $audit->record($request->user(), 'delete_site', 'Site', $id, $label, $request);

        return response()->json(['message' => 'Site deleted successfully.']);
    }

    /**
     * Realtime ICMP Ping check for Site Gateway (supports primary and backup providers).
     * Uses strict IPv4 validation and Process argument array (zero shell injection).
     */
    public function pingGateway(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'gateway_ip' => ['required', 'ipv4'],
            'site_id' => ['nullable', 'exists:sites,id'],
            'provider_index' => ['nullable', 'integer', 'min:0', 'max:9'],
        ]);

        $ip = $validated['gateway_ip'];
        $isWindows = PHP_OS_FAMILY === 'Windows';

        $command = $isWindows
            ? ['ping', '-n', '1', '-w', '1500', $ip]
            : ['ping', '-c', '1', '-W', '2', $ip];

        $process = new Process($command);
        $process->setTimeout(4);
        $process->run();

        $output = $process->getOutput().' '.$process->getErrorOutput();
        $isOnline = false;
        $latencyMs = null;

        if ($process->isSuccessful()) {
            // Windows outputs "time=12ms" or "time<1ms" or "waktu=12ms"; Linux outputs "time=12.4 ms"
            if (preg_match('/(?:time|waktu)\s*<\s*1\s*ms/i', $output)) {
                $isOnline = true;
                $latencyMs = 0.5;
            } elseif (preg_match('/(?:time|waktu)\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*ms/i', $output, $m)) {
                $isOnline = true;
                $latencyMs = round((float) $m[1], 2);
            } elseif (preg_match('/TTL\s*=\s*\d+/i', $output)) {
                $isOnline = true;
                $latencyMs = 1.0;
            }
        }

        $status = $isOnline ? 'online' : 'timeout';

        // Optionally persist live result directly to the site & provider record
        if (! empty($validated['site_id'])) {
            $site = Site::find($validated['site_id']);
            if ($site) {
                $idx = (int) ($validated['provider_index'] ?? 0);
                $providers = is_array($site->providers_json) ? $site->providers_json : [];

                if (empty($providers) && $idx === 0) {
                    $providers = [[
                        'name' => $site->network_provider ?? ($site->uplink_label ?? ''),
                        'bandwidth_mbps' => $site->bandwidth_mbps,
                        'bandwidth_type' => $site->bandwidth_type ?? 'Dedicated',
                        'gateway_ip' => $ip,
                        'gateway_status' => $status,
                        'latency_ms' => $latencyMs,
                        'public_ip' => $site->public_ip,
                    ]];
                } elseif (isset($providers[$idx])) {
                    $providers[$idx]['gateway_ip'] = $ip;
                    $providers[$idx]['gateway_status'] = $status;
                    $providers[$idx]['latency_ms'] = $latencyMs;
                }

                $updateData = [
                    'providers_json' => $providers,
                    'uplink_status' => $this->computeUplinkStatus($providers, $isOnline ? 'online' : 'offline'),
                ];

                if ($idx === 0) {
                    $updateData['gateway_ip'] = $ip;
                    $updateData['gateway_status'] = $status;
                    $updateData['latency_ms'] = $latencyMs;
                }

                $site->update($updateData);
            }
        }

        return response()->json([
            'gateway_ip' => $ip,
            'protocol' => 'ICMP',
            'status' => $status,
            'latency_ms' => $latencyMs,
            'checked_at' => now()->toIso8601String(),
        ]);
    }

    /**
     * Normalize providers array and keep primary flat columns synchronized for backward compatibility.
     *
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    private function applyProviderPayload(array $validated, ?Site $existing): array
    {
        $hasProvidersKey = array_key_exists('providers', $validated);
        $rawProviders = $validated['providers'] ?? null;
        unset($validated['providers']);

        if ($hasProvidersKey && is_array($rawProviders)) {
            $normalized = [];
            foreach ($rawProviders as $p) {
                $name = isset($p['name']) ? trim((string) $p['name']) : '';
                $bwMbps = isset($p['bandwidth_mbps']) && $p['bandwidth_mbps'] !== '' && $p['bandwidth_mbps'] !== null
                    ? (float) $p['bandwidth_mbps']
                    : null;
                $bwType = $p['bandwidth_type'] ?? 'Dedicated';
                $gwIp = isset($p['gateway_ip']) && trim((string) $p['gateway_ip']) !== ''
                    ? trim((string) $p['gateway_ip'])
                    : null;
                $gwStatus = $p['gateway_status'] ?? 'unknown';
                $lat = isset($p['latency_ms']) && $p['latency_ms'] !== '' && $p['latency_ms'] !== null
                    ? (float) $p['latency_ms']
                    : null;
                $pubIp = isset($p['public_ip']) && trim((string) $p['public_ip']) !== ''
                    ? trim((string) $p['public_ip'])
                    : null;

                if ($name === '' && $bwMbps === null && $gwIp === null && $pubIp === null) {
                    continue;
                }

                $normalized[] = [
                    'name' => $name,
                    'bandwidth_mbps' => $bwMbps,
                    'bandwidth_type' => $bwType,
                    'gateway_ip' => $gwIp,
                    'gateway_status' => $gwStatus,
                    'latency_ms' => $lat,
                    'public_ip' => $pubIp,
                ];
            }

            $validated['providers_json'] = $normalized;

            $primary = $normalized[0] ?? null;
            $validated['network_provider'] = $primary ? ($primary['name'] !== '' ? $primary['name'] : null) : null;
            $validated['bandwidth_mbps'] = $primary ? $primary['bandwidth_mbps'] : null;
            $validated['bandwidth_type'] = $primary ? $primary['bandwidth_type'] : null;
            $validated['gateway_ip'] = $primary ? $primary['gateway_ip'] : null;
            $validated['gateway_status'] = $primary ? $primary['gateway_status'] : 'unknown';
            $validated['public_ip'] = $primary ? $primary['public_ip'] : null;
            $validated['latency_ms'] = $primary ? $primary['latency_ms'] : null;
            $validated['uplink_label'] = $validated['network_provider'] ?? ($validated['uplink_label'] ?? null);
            $validated['uplink_status'] = $this->computeUplinkStatus(
                $normalized,
                $validated['uplink_status'] ?? ($existing?->uplink_status ?? 'online')
            );

            return $validated;
        }

        // Legacy flat-field request path
        if ($existing === null) {
            $validated['gateway_status'] = $validated['gateway_status'] ?? 'unknown';
            $validated['uplink_label'] = $validated['network_provider'] ?? ($validated['uplink_label'] ?? null);
            $validated['uplink_status'] = match ($validated['gateway_status']) {
                'online' => 'online',
                'timeout' => 'offline',
                default => $validated['uplink_status'] ?? 'online',
            };
        } else {
            if (array_key_exists('network_provider', $validated)) {
                $validated['uplink_label'] = $validated['network_provider'];
            }
            if (isset($validated['gateway_status'])) {
                $validated['uplink_status'] = match ($validated['gateway_status']) {
                    'online' => 'online',
                    'timeout' => 'offline',
                    default => $validated['uplink_status'] ?? $existing->uplink_status,
                };
            }
        }

        return $validated;
    }

    /**
     * @param  array<int, array<string, mixed>>  $providers
     */
    private function computeUplinkStatus(array $providers, string $fallback): string
    {
        $online = 0;
        $timeout = 0;
        foreach ($providers as $p) {
            $st = $p['gateway_status'] ?? 'unknown';
            if ($st === 'online') {
                $online++;
            } elseif ($st === 'timeout') {
                $timeout++;
            }
        }

        if ($online > 0 && $timeout > 0) {
            return 'degraded';
        }
        if ($online > 0) {
            return 'online';
        }
        if ($timeout > 0) {
            return 'offline';
        }

        return $fallback;
    }
}
