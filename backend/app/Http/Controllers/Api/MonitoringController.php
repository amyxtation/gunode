<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\LibreNmsAlert;
use App\Models\PollerSetting;
use App\Services\AuditLogger;
use App\Services\LibreNmsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\Rule;

class MonitoringController extends Controller
{
    public function settings(LibreNmsService $service): JsonResponse
    {
        $cfg = $service->resolveConfig();
        $setting = $cfg['setting'];

        return response()->json([
            'data' => [
                'base_url' => $cfg['raw_base_url'],
                'api_base_url' => $cfg['api_base_url'],
                'configured' => $cfg['configured'],
                'api_token_masked' => $cfg['masked_token'],
                'sync_interval_minutes' => $cfg['sync_interval_minutes'],
                'verify_ssl' => $cfg['verify_ssl'],
                'last_sync_at' => $setting?->last_sync_at?->toIso8601String(),
                'last_sync_ok' => $setting?->last_sync_ok,
                'last_sync_message' => $setting?->last_sync_message,
            ],
        ]);
    }

    public function updateSettings(Request $request, LibreNmsService $service, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'base_url' => ['required', 'url', 'max:255'],
            'api_token' => ['nullable', 'string', 'max:512'],
            'sync_interval_minutes' => ['nullable', 'integer', Rule::in([1, 2, 5])],
            'verify_ssl' => ['nullable', 'boolean'],
        ]);

        $setting = PollerSetting::current();
        $cleanUrl = rtrim(trim($validated['base_url']), '/');
        $payload = [
            'base_url' => $cleanUrl,
            'sync_interval_minutes' => $validated['sync_interval_minutes'] ?? ($setting?->sync_interval_minutes ?? 2),
            'verify_ssl' => array_key_exists('verify_ssl', $validated)
                ? (bool) $validated['verify_ssl']
                : ($setting ? (bool) $setting->verify_ssl : true),
        ];

        if (! empty($validated['api_token']) && trim($validated['api_token']) !== '') {
            $payload['api_token_encrypted'] = Crypt::encryptString(trim($validated['api_token']));
        }

        if ($setting) {
            $setting->update($payload);
        } else {
            $setting = PollerSetting::create($payload);
        }

        $audit->record(
            $request->user(),
            'librenms_sync',
            'System',
            $setting->id,
            "Updated monitoring poller endpoint ({$cleanUrl})",
            $request
        );

        return $this->settings($service);
    }

    public function testConnection(Request $request, LibreNmsService $service): JsonResponse
    {
        $validated = $request->validate([
            'base_url' => ['nullable', 'url', 'max:255'],
            'api_token' => ['nullable', 'string', 'max:512'],
            'verify_ssl' => ['nullable', 'boolean'],
        ]);

        $result = $service->testConnection(
            $validated['base_url'] ?? null,
            $validated['api_token'] ?? null,
            array_key_exists('verify_ssl', $validated) ? (bool) $validated['verify_ssl'] : null,
        );

        return response()->json($result, $result['ok'] ? 200 : 502);
    }

    public function remoteDevices(LibreNmsService $service): JsonResponse
    {
        $result = $service->listRemoteDevices();

        return response()->json($result, $result['ok'] ? 200 : 502);
    }

    public function importDevices(Request $request, LibreNmsService $service, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['required', 'integer', 'exists:sites,id'],
            'remote_device_ids' => ['required', 'array', 'min:1'],
            'remote_device_ids.*' => ['integer'],
        ]);

        $result = $service->importRemoteDevices(
            (int) $validated['site_id'],
            $validated['remote_device_ids']
        );

        $audit->record(
            $request->user(),
            'librenms_sync',
            'System',
            (int) $validated['site_id'],
            $result['message'],
            $request
        );

        return response()->json($result, $result['ok'] ? 200 : 502);
    }

    public function sync(Request $request, LibreNmsService $service, AuditLogger $audit): JsonResponse
    {
        $result = $service->syncDevices();

        $audit->record(
            $request->user(),
            'librenms_sync',
            'System',
            null,
            $result['message'],
            $request
        );

        return response()->json($result, $result['ok'] ? 200 : 502);
    }

    public function overview(Request $request, LibreNmsService $service): JsonResponse
    {
        $siteId = $request->query('site_id');

        $deviceQuery = Device::with(['site:id,name,code', 'latestTelemetry'])->orderBy('site_id')->orderBy('name');
        if ($siteId !== null && $siteId !== '' && $siteId !== 'all') {
            $deviceQuery->where('site_id', $siteId);
        }
        $devices = $deviceQuery->get();

        $alertsQuery = LibreNmsAlert::with('device:id,site_id,name,primary_ip,status')
            ->whereNull('resolved_at')
            ->orderByDesc('triggered_at');

        if ($siteId !== null && $siteId !== '' && $siteId !== 'all') {
            $alertsQuery->whereHas('device', fn ($q) => $q->where('site_id', $siteId));
        }

        $cfg = $service->resolveConfig();
        $setting = $cfg['setting'];

        return response()->json([
            'librenms' => [
                'base_url' => $cfg['raw_base_url'],
                'api_base_url' => $cfg['api_base_url'],
                'configured' => $cfg['configured'],
                'api_token_masked' => $cfg['masked_token'],
                'sync_interval_minutes' => $cfg['sync_interval_minutes'],
                'verify_ssl' => $cfg['verify_ssl'],
                'last_sync_at' => $setting?->last_sync_at?->toIso8601String(),
                'last_sync_ok' => $setting?->last_sync_ok,
                'last_sync_message' => $setting?->last_sync_message,
            ],
            'devices' => $devices,
            'alerts' => $alertsQuery->get(),
        ]);
    }

    public function deviceMetrics(Request $request, Device $device): JsonResponse
    {
        $range = strtoupper((string) $request->query('range', '6H'));
        $since = match ($range) {
            '1H' => now()->subHour(),
            '24H' => now()->subDay(),
            '7D' => now()->subDays(7),
            default => now()->subHours(6),
        };

        $snapshots = DeviceTelemetrySnapshot::where('device_id', $device->id)
            ->where('polled_at', '>=', $since)
            ->orderBy('polled_at')
            ->limit(240)
            ->get();

        return response()->json([
            'device' => $device->load('site:id,name,code'),
            'range' => $range,
            'snapshots' => $snapshots,
        ]);
    }

    public function acknowledgeAlert(Request $request, LibreNmsAlert $alert): JsonResponse
    {
        $alert->update([
            'acknowledged' => ! $alert->acknowledged,
            'acknowledged_by' => $alert->acknowledged ? null : $request->user()?->id,
        ]);

        return response()->json(['data' => $alert->fresh()]);
    }
}
