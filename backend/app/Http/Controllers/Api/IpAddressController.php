<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\IpAddress;
use App\Models\Subnet;
use App\Services\AuditLogger;
use App\Services\CidrService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class IpAddressController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = IpAddress::with('device:id,name,type,status')->orderBy('subnet_id')->orderBy('ip_address');

        if ($request->filled('subnet_id')) {
            $query->where('subnet_id', $request->query('subnet_id'));
        }

        return response()->json(['data' => $query->get()]);
    }

    public function store(Request $request, CidrService $cidrService, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'subnet_id' => ['required', 'exists:subnets,id'],
            'device_id' => ['nullable', 'exists:devices,id'],
            'ip_address' => ['required', 'ipv4'],
            'status' => ['required', Rule::in(['available', 'used', 'reserved', 'dhcp'])],
            'label' => ['nullable', 'string', 'max:255'],
        ]);

        $subnet = Subnet::findOrFail($validated['subnet_id']);

        if (! $cidrService->isHostInCidr($validated['ip_address'], $subnet->cidr)) {
            throw ValidationException::withMessages([
                'ip_address' => ["IP {$validated['ip_address']} berada di luar rentang host subnet {$subnet->cidr}."],
            ]);
        }

        if (IpAddress::where('ip_address', $validated['ip_address'])->exists()) {
            throw ValidationException::withMessages([
                'ip_address' => ["Konflik IP! Alamat {$validated['ip_address']} sudah dialokasikan."],
            ]);
        }

        $record = IpAddress::create($validated);

        $audit->record(
            $request->user(),
            'allocate_ip',
            'IPAddress',
            $record->id,
            "{$record->ip_address} ({$record->status})",
            $request
        );

        return response()->json(['data' => $record->load('device:id,name,type,status')], 201);
    }

    public function update(Request $request, IpAddress $ipAddress, CidrService $cidrService, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'device_id' => ['nullable', 'exists:devices,id'],
            'ip_address' => ['sometimes', 'required', 'ipv4'],
            'status' => ['sometimes', 'required', Rule::in(['available', 'used', 'reserved', 'dhcp'])],
            'label' => ['nullable', 'string', 'max:255'],
        ]);

        if (isset($validated['ip_address'])) {
            $subnet = $ipAddress->subnet;
            if (! $cidrService->isHostInCidr($validated['ip_address'], $subnet->cidr)) {
                throw ValidationException::withMessages([
                    'ip_address' => ["IP {$validated['ip_address']} berada di luar rentang subnet {$subnet->cidr}."],
                ]);
            }

            $duplicate = IpAddress::where('ip_address', $validated['ip_address'])
                ->where('id', '!=', $ipAddress->id)
                ->exists();
            if ($duplicate) {
                throw ValidationException::withMessages([
                    'ip_address' => ["Konflik IP! Alamat {$validated['ip_address']} sudah dipakai."],
                ]);
            }
        }

        $ipAddress->update($validated);

        $audit->record(
            $request->user(),
            'allocate_ip',
            'IPAddress',
            $ipAddress->id,
            "{$ipAddress->ip_address} ({$ipAddress->status})",
            $request
        );

        return response()->json(['data' => $ipAddress->fresh()->load('device:id,name,type,status')]);
    }

    public function destroy(Request $request, IpAddress $ipAddress, AuditLogger $audit): JsonResponse
    {
        $ipLabel = (string) $ipAddress->ip_address;
        $id = $ipAddress->id;
        $ipAddress->delete();

        $audit->record($request->user(), 'release_ip', 'IPAddress', $id, $ipLabel, $request);

        return response()->json(['message' => 'Alokasi IP dibebaskan kembali menjadi Available.']);
    }
}
