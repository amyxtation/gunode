<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\Rule;

class DeviceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = Device::with(['site:id,name,code', 'latestTelemetry'])
            ->withCount('credentials')
            ->orderBy('site_id')
            ->orderBy('name');

        if ($request->filled('site_id') && $request->query('site_id') !== 'all') {
            $query->where('site_id', $request->query('site_id'));
        }
        if ($request->filled('type') && $request->query('type') !== 'all') {
            $query->where('type', $request->query('type'));
        }
        if ($request->filled('status') && $request->query('status') !== 'all') {
            $query->where('status', $request->query('status'));
        }
        if ($request->filled('search')) {
            $term = '%'.strtolower((string) $request->query('search')).'%';
            $query->where(function ($q) use ($term) {
                $q->whereRaw('LOWER(name) LIKE ?', [$term])
                    ->orWhereRaw('LOWER(COALESCE(vendor, \'\')) LIKE ?', [$term])
                    ->orWhereRaw('LOWER(COALESCE(model, \'\')) LIKE ?', [$term])
                    ->orWhereRaw('CAST(primary_ip AS TEXT) LIKE ?', [$term]);
            });
        }

        return response()->json(['data' => $query->get()]);
    }

    public function show(Device $device): JsonResponse
    {
        $device->load([
            'site:id,name,code',
            'ipAddresses.subnet:id,name,cidr',
            'credentials',
            'latestTelemetry',
        ]);

        return response()->json(['data' => $device]);
    }

    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['required', 'exists:sites,id'],
            'name' => ['required', 'string', 'max:255'],
            'type' => ['required', Rule::in(['router', 'switch', 'server', 'nas', 'ap', 'firewall'])],
            'vendor' => ['nullable', 'string', 'max:100'],
            'model' => ['nullable', 'string', 'max:150'],
            'serial_number' => ['nullable', 'string', 'max:150'],
            'primary_ip' => ['nullable', 'ipv4'],
            'monitor_mode' => ['nullable', Rule::in(['icmp', 'icmp_snmp', 'tcp', 'disabled'])],
            'snmp_community' => ['nullable', 'string', 'max:255'],
            'snmp_port' => ['nullable', 'integer', 'between:1,65535'],
            'tcp_port' => ['nullable', 'integer', 'between:1,65535'],
            'status' => ['nullable', Rule::in(['up', 'down', 'unknown'])],
            'notes' => ['nullable', 'string'],
        ]);

        $payload = collect($validated)->except(['snmp_community'])->all();
        $payload['status'] = $payload['status'] ?? 'unknown';
        $payload['monitor_mode'] = $payload['monitor_mode'] ?? (
            in_array($payload['type'], ['router', 'switch', 'firewall', 'nas', 'ap'], true)
                ? 'icmp_snmp'
                : 'icmp'
        );
        $payload['snmp_port'] = $payload['snmp_port'] ?? 161;
        $payload['last_polled_at'] = now();

        if (! empty($validated['snmp_community']) && trim($validated['snmp_community']) !== '') {
            $payload['snmp_community_encrypted'] = Crypt::encryptString(trim($validated['snmp_community']));
        }

        $device = Device::create($payload);

        $audit->record(
            $request->user(),
            'create_device',
            'Device',
            $device->id,
            "{$device->name} ({$device->primary_ip})",
            $request
        );

        return response()->json(['data' => $device->load('site:id,name,code')], 201);
    }

    public function update(Request $request, Device $device, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['sometimes', 'required', 'exists:sites,id'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'type' => ['sometimes', 'required', Rule::in(['router', 'switch', 'server', 'nas', 'ap', 'firewall'])],
            'vendor' => ['nullable', 'string', 'max:100'],
            'model' => ['nullable', 'string', 'max:150'],
            'serial_number' => ['nullable', 'string', 'max:150'],
            'primary_ip' => ['nullable', 'ipv4'],
            'monitor_mode' => ['sometimes', Rule::in(['icmp', 'icmp_snmp', 'tcp', 'disabled'])],
            'snmp_community' => ['nullable', 'string', 'max:255'],
            'clear_snmp_community' => ['sometimes', 'boolean'],
            'snmp_port' => ['sometimes', 'integer', 'between:1,65535'],
            'tcp_port' => ['nullable', 'integer', 'between:1,65535'],
            'status' => ['sometimes', Rule::in(['up', 'down', 'unknown'])],
            'uptime_text' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string'],
        ]);

        $payload = collect($validated)->except(['snmp_community', 'clear_snmp_community'])->all();

        if (! empty($validated['clear_snmp_community'])) {
            $payload['snmp_community_encrypted'] = null;
        } elseif (! empty($validated['snmp_community']) && trim($validated['snmp_community']) !== '') {
            $payload['snmp_community_encrypted'] = Crypt::encryptString(trim($validated['snmp_community']));
        }

        $device->update($payload);

        $audit->record(
            $request->user(),
            'update_device',
            'Device',
            $device->id,
            $device->name,
            $request
        );

        return response()->json(['data' => $device->fresh()->load('site:id,name,code')]);
    }

    public function destroy(Request $request, Device $device, AuditLogger $audit): JsonResponse
    {
        $label = "{$device->name} ({$device->primary_ip})";
        $id = $device->id;
        $device->delete();

        $audit->record($request->user(), 'delete_device', 'Device', $id, $label, $request);

        return response()->json(['message' => 'Device deleted successfully.']);
    }
}
