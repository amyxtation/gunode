<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\DeviceInterface;
use App\Models\DeviceInterfaceSnapshot;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\LibreNmsAlert;
use App\Models\PollerSetting;
use App\Services\AlertNotificationService;
use App\Services\AuditLogger;
use App\Services\NativePollerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\Rule;

class MonitoringController extends Controller
{
    public function settings(): JsonResponse
    {
        $setting = PollerSetting::currentOrCreate();

        return response()->json(['data' => $setting->toSafeArray()]);
    }

    public function updateSettings(Request $request, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'sync_interval_minutes' => ['sometimes', 'integer', Rule::in([1, 2, 5])],
            'default_snmp_community' => ['nullable', 'string', 'max:255'],
            'default_snmp_port' => ['sometimes', 'integer', 'between:1,65535'],
            'ping_timeout_ms' => ['sometimes', 'integer', 'between:500,10000'],
            'down_threshold_count' => ['sometimes', 'integer', 'between:1,10'],
            'latency_warn_ms' => ['sometimes', 'integer', 'between:10,5000'],
            'cpu_warn_percent' => ['sometimes', 'integer', 'between:10,99'],
            'cpu_crit_percent' => ['sometimes', 'integer', 'between:15,100'],
            'mem_warn_percent' => ['sometimes', 'integer', 'between:10,99'],
            'mem_crit_percent' => ['sometimes', 'integer', 'between:15,100'],
            'retention_days' => ['sometimes', 'integer', 'between:1,365'],
            // Email (SMTP)
            'notify_email_enabled' => ['sometimes', 'boolean'],
            'smtp_host' => ['nullable', 'string', 'max:255'],
            'smtp_port' => ['sometimes', 'integer', 'between:1,65535'],
            'smtp_encryption' => ['sometimes', Rule::in(['tls', 'ssl', 'none'])],
            'smtp_username' => ['nullable', 'string', 'max:255'],
            'smtp_password' => ['nullable', 'string', 'max:255'],
            'smtp_from_address' => ['nullable', 'email', 'max:255'],
            'smtp_from_name' => ['nullable', 'string', 'max:120'],
            'alert_email_recipients' => ['nullable', 'string', 'max:1000'],
            // WhatsApp
            'notify_whatsapp_enabled' => ['sometimes', 'boolean'],
            'whatsapp_provider' => ['sometimes', Rule::in(['fonnte', 'wablas', 'waha', 'custom'])],
            'whatsapp_api_url' => ['nullable', 'url:http,https', 'max:255'],
            'whatsapp_api_token' => ['nullable', 'string', 'max:512'],
            'whatsapp_targets' => ['nullable', 'string', 'max:1000'],
            'whatsapp_session' => ['nullable', 'string', 'max:100'],
            'notify_on_recovery' => ['sometimes', 'boolean'],
        ]);

        $setting = PollerSetting::currentOrCreate();

        $payload = collect($validated)->except([
            'default_snmp_community',
            'smtp_password',
            'whatsapp_api_token',
        ])->all();

        if (! empty($validated['default_snmp_community']) && trim($validated['default_snmp_community']) !== '') {
            $payload['default_snmp_community_encrypted'] = Crypt::encryptString(trim($validated['default_snmp_community']));
        }
        if (! empty($validated['smtp_password']) && trim($validated['smtp_password']) !== '') {
            $payload['smtp_password_encrypted'] = Crypt::encryptString(trim($validated['smtp_password']));
        }
        if (! empty($validated['whatsapp_api_token']) && trim($validated['whatsapp_api_token']) !== '') {
            $payload['whatsapp_api_token_encrypted'] = Crypt::encryptString(trim($validated['whatsapp_api_token']));
        }

        $setting->update($payload);

        $audit->record(
            $request->user(),
            'librenms_sync',
            'System',
            $setting->id,
            'Updated native monitoring & alert notification settings',
            $request
        );

        return response()->json(['data' => $setting->fresh()->toSafeArray()]);
    }

    public function pollAll(Request $request, NativePollerService $poller, AuditLogger $audit): JsonResponse
    {
        $result = $poller->pollAll();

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

    public function pollDevice(Request $request, Device $device, NativePollerService $poller): JsonResponse
    {
        $result = $poller->pollSingleDevice($device);

        return response()->json($result, $result['ok'] ? 200 : 422);
    }

    public function testEmail(Request $request, AlertNotificationService $notifier): JsonResponse
    {
        $validated = $request->validate([
            'recipient' => ['nullable', 'string', 'max:500'],
        ]);

        $settings = PollerSetting::currentOrCreate();
        $result = $notifier->sendTestEmail($settings, $validated['recipient'] ?? null);

        return response()->json($result, $result['ok'] ? 200 : 422);
    }

    public function testWhatsApp(Request $request, AlertNotificationService $notifier): JsonResponse
    {
        $validated = $request->validate([
            'target' => ['nullable', 'string', 'max:500'],
        ]);

        $settings = PollerSetting::currentOrCreate();
        $result = $notifier->sendTestWhatsApp($settings, $validated['target'] ?? null);

        return response()->json($result, $result['ok'] ? 200 : 422);
    }

    public function overview(Request $request): JsonResponse
    {
        $siteId = $request->query('site_id');

        $deviceQuery = Device::with(['site:id,name,code', 'latestTelemetry'])
            ->orderBy('site_id')
            ->orderBy('name');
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

        $setting = PollerSetting::currentOrCreate();

        return response()->json([
            'settings' => $setting->toSafeArray(),
            'devices' => $devices,
            'alerts' => $alertsQuery->get(),
        ]);
    }

    /**
     * Aggregated real historical telemetry time-series across all devices (or one site).
     */
    public function aggregateMetrics(Request $request): JsonResponse
    {
        $range = strtoupper((string) $request->query('range', '6H'));
        $siteId = $request->query('site_id');
        $since = $this->rangeStart($range);

        $query = DeviceTelemetrySnapshot::query()
            ->where('polled_at', '>=', $since)
            ->orderBy('polled_at');

        if ($siteId !== null && $siteId !== '' && $siteId !== 'all') {
            $deviceIds = Device::where('site_id', $siteId)->pluck('id');
            $query->whereIn('device_id', $deviceIds);
        }

        $rows = $query->limit(2000)->get();

        // Bucket granularity matched to selected timeline window
        $bucketSec = match ($range) {
            '5M' => 15,
            '15M' => 30,
            '30M' => 60,
            '1H' => 60,
            '6H' => 120,
            '24H' => 600,
            '7D' => 3600,
            default => 120,
        };

        $buckets = [];
        foreach ($rows as $row) {
            $ts = $row->polled_at->getTimestamp();
            $key = (int) (floor($ts / $bucketSec) * $bucketSec);
            if (! isset($buckets[$key])) {
                $buckets[$key] = [
                    'ts' => $key,
                    'ping_sum' => 0.0,
                    'ping_cnt' => 0,
                    'cpu_sum' => 0.0,
                    'mem_sum' => 0.0,
                    'snmp_cnt' => 0,
                    'in_sum' => 0.0,
                    'out_sum' => 0.0,
                ];
            }
            if ($row->ping_ms !== null) {
                $buckets[$key]['ping_sum'] += (float) $row->ping_ms;
                $buckets[$key]['ping_cnt']++;
            }
            if ($row->snmp_status === 'ok') {
                $buckets[$key]['cpu_sum'] += (float) $row->cpu_percent;
                $buckets[$key]['mem_sum'] += (float) $row->mem_percent;
                $buckets[$key]['snmp_cnt']++;
            }
            $buckets[$key]['in_sum'] += (float) $row->traffic_in_mbps;
            $buckets[$key]['out_sum'] += (float) $row->traffic_out_mbps;
        }

        ksort($buckets);
        $series = [];
        foreach ($buckets as $b) {
            $series[] = [
                'polled_at' => date(DATE_ATOM, $b['ts']),
                'ping_ms' => $b['ping_cnt'] > 0 ? round($b['ping_sum'] / $b['ping_cnt'], 2) : 0,
                'cpu_percent' => $b['snmp_cnt'] > 0 ? (int) round($b['cpu_sum'] / $b['snmp_cnt']) : 0,
                'mem_percent' => $b['snmp_cnt'] > 0 ? (int) round($b['mem_sum'] / $b['snmp_cnt']) : 0,
                'traffic_in_mbps' => round($b['in_sum'], 2),
                'traffic_out_mbps' => round($b['out_sum'], 2),
            ];
        }

        return response()->json([
            'range' => $range,
            'snapshots' => array_slice($series, -120),
        ]);
    }

    public function deviceMetrics(Request $request, Device $device): JsonResponse
    {
        $range = strtoupper((string) $request->query('range', '6H'));
        $since = $this->rangeStart($range);

        $snapshots = DeviceTelemetrySnapshot::where('device_id', $device->id)
            ->where('polled_at', '>=', $since)
            ->orderBy('polled_at')
            ->limit(360)
            ->get();

        return response()->json([
            'device' => $device->load('site:id,name,code'),
            'range' => $range,
            'snapshots' => $snapshots,
        ]);
    }

    /**
     * List all SNMP auto-discovered interfaces and their live traffic counters for a device.
     */
    public function deviceInterfaces(Device $device): JsonResponse
    {
        $interfaces = DeviceInterface::where('device_id', $device->id)
            ->orderByRaw("CASE WHEN oper_status = 'up' THEN 0 ELSE 1 END")
            ->orderBy('if_index')
            ->get();

        return response()->json([
            'device_id' => $device->id,
            'interfaces' => $interfaces,
        ]);
    }

    /**
     * Historical traffic time-series for one specific SNMP interface on a device.
     */
    public function interfaceMetrics(Request $request, Device $device, int $ifIndex): JsonResponse
    {
        $range = strtoupper((string) $request->query('range', '6H'));
        $since = $this->rangeStart($range);

        $iface = DeviceInterface::where('device_id', $device->id)
            ->where('if_index', $ifIndex)
            ->first();

        $snapshots = DeviceInterfaceSnapshot::where('device_id', $device->id)
            ->where('if_index', $ifIndex)
            ->where('polled_at', '>=', $since)
            ->orderBy('polled_at')
            ->limit(360)
            ->get();

        return response()->json([
            'device_id' => $device->id,
            'interface' => $iface,
            'range' => $range,
            'snapshots' => $snapshots,
        ]);
    }

    /**
     * Lightweight 1-second live ping endpoint (does not write DB snapshots).
     */
    public function livePing(Device $device, NativePollerService $poller): JsonResponse
    {
        $result = $poller->livePingDevice($device);

        return response()->json($result, $result['ok'] ? 200 : 422);
    }

    public function acknowledgeAlert(Request $request, LibreNmsAlert $alert): JsonResponse
    {
        $alert->update([
            'acknowledged' => ! $alert->acknowledged,
            'acknowledged_by' => $alert->acknowledged ? null : $request->user()?->id,
        ]);

        return response()->json(['data' => $alert->fresh()]);
    }

    private function rangeStart(string $range): \Illuminate\Support\Carbon
    {
        return match ($range) {
            '5M' => now()->subMinutes(5),
            '15M' => now()->subMinutes(15),
            '30M' => now()->subMinutes(30),
            '1H' => now()->subHour(),
            '24H' => now()->subDay(),
            '7D' => now()->subDays(7),
            default => now()->subHours(6),
        };
    }
}
