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
            'public_ip' => [
                'nullable',
                'string',
                'max:43',
                'regex:/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:3[0-2]|[12]?\d)$/',
            ],
            'uplink_status' => ['nullable', Rule::in(['online', 'degraded', 'offline'])],
            'uplink_label' => ['nullable', 'string', 'max:255'],
            'latency_ms' => ['nullable', 'numeric', 'min:0'],
        ], [
            'public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
        ]);

        $validated['code'] = strtoupper(trim($validated['code']));
        $validated['gateway_status'] = $validated['gateway_status'] ?? 'unknown';
        $validated['uplink_label'] = $validated['network_provider'] ?? ($validated['uplink_label'] ?? null);
        $validated['uplink_status'] = match ($validated['gateway_status']) {
            'online' => 'online',
            'timeout' => 'offline',
            default => $validated['uplink_status'] ?? 'online',
        };

        $site = Site::create($validated);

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
            'public_ip' => [
                'nullable',
                'string',
                'max:43',
                'regex:/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/(?:3[0-2]|[12]?\d)$/',
            ],
            'uplink_status' => ['nullable', Rule::in(['online', 'degraded', 'offline'])],
            'uplink_label' => ['nullable', 'string', 'max:255'],
            'latency_ms' => ['nullable', 'numeric', 'min:0'],
        ], [
            'public_ip.regex' => 'Public IP must use subnet format 0.0.0.0/0 (e.g. 103.41.204.10/29).',
        ]);

        if (isset($validated['code'])) {
            $validated['code'] = strtoupper(trim($validated['code']));
        }
        if (array_key_exists('network_provider', $validated)) {
            $validated['uplink_label'] = $validated['network_provider'];
        }
        if (isset($validated['gateway_status'])) {
            $validated['uplink_status'] = match ($validated['gateway_status']) {
                'online' => 'online',
                'timeout' => 'offline',
                default => $validated['uplink_status'] ?? $site->uplink_status,
            };
        }

        $site->update($validated);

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
     * Realtime ICMP Ping check for Site Gateway.
     * Uses strict IPv4 validation and Process argument array (zero shell injection).
     */
    public function pingGateway(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'gateway_ip' => ['required', 'ipv4'],
            'site_id' => ['nullable', 'exists:sites,id'],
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

        // Optionally persist live result directly to the site record
        if (! empty($validated['site_id'])) {
            $site = Site::find($validated['site_id']);
            if ($site) {
                $site->update([
                    'gateway_ip' => $ip,
                    'gateway_status' => $status,
                    'uplink_status' => $isOnline ? 'online' : 'offline',
                    'latency_ms' => $latencyMs,
                ]);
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
}
