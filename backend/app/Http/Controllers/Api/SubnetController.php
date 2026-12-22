<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Subnet;
use App\Services\CidrService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class SubnetController extends Controller
{
    public function index(Request $request, CidrService $cidrService): JsonResponse
    {
        $query = Subnet::with('site:id,name,code')
            ->withCount([
                'ipAddresses as used_count' => fn ($q) => $q->where('status', 'used'),
                'ipAddresses as reserved_count' => fn ($q) => $q->where('status', 'reserved'),
                'ipAddresses as dhcp_count' => fn ($q) => $q->where('status', 'dhcp'),
            ])
            ->orderBy('site_id')
            ->orderBy('vlan_id');

        if ($request->filled('site_id') && $request->query('site_id') !== 'all') {
            $query->where('site_id', $request->query('site_id'));
        }

        $subnets = $query->get()->map(function (Subnet $subnet) use ($cidrService) {
            $parsed = $cidrService->parse($subnet->cidr);
            $subnet->setAttribute('usable_capacity', $parsed['usable_capacity'] ?? 254);

            return $subnet;
        });

        return response()->json(['data' => $subnets]);
    }

    public function store(Request $request, CidrService $cidrService): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['required', 'exists:sites,id'],
            'name' => ['required', 'string', 'max:255'],
            'vlan_id' => ['nullable', 'integer', 'between:1,4094'],
            'cidr' => ['required', 'string', 'max:64'],
            'gateway' => ['nullable', 'ipv4'],
            'dns_servers' => ['nullable', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
        ]);

        $parsed = $cidrService->parse($validated['cidr']);
        if ($parsed === null) {
            throw ValidationException::withMessages([
                'cidr' => ['Format CIDR tidak valid. Gunakan IPv4 prefix /16 hingga /30 (contoh: 10.10.30.0/24).'],
            ]);
        }

        $normalizedCidr = $parsed['normalized'];

        if (! empty($validated['gateway']) && ! $cidrService->isHostInCidr($validated['gateway'], $normalizedCidr)) {
            throw ValidationException::withMessages([
                'gateway' => ["Gateway {$validated['gateway']} berada di luar rentang {$normalizedCidr}."],
            ]);
        }

        // Prevent duplicate or overlapping CIDR blocks
        $existingSubnets = Subnet::all(['id', 'cidr']);
        foreach ($existingSubnets as $existing) {
            if ($cidrService->cidrsOverlap($normalizedCidr, $existing->cidr)) {
                throw ValidationException::withMessages([
                    'cidr' => ["CIDR {$normalizedCidr} bertabrakan/overlap dengan subnet {$existing->cidr}."],
                ]);
            }
        }

        $validated['cidr'] = $normalizedCidr;
        $subnet = Subnet::create($validated);

        return response()->json(['data' => $subnet->load('site:id,name,code')], 201);
    }

    /**
     * Generates full host IP grid (.1 - .254 for /24) with allocation status (PRD 03).
     */
    public function grid(Subnet $subnet, CidrService $cidrService): JsonResponse
    {
        $slots = $cidrService->expandHostSlots($subnet->cidr);
        $allocated = $subnet->ipAddresses()
            ->with('device:id,name,type,status,primary_ip')
            ->get()
            ->keyBy(fn ($ip) => explode('/', (string) $ip->ip_address)[0]);

        $grid = [];
        $counts = ['available' => 0, 'used' => 0, 'reserved' => 0, 'dhcp' => 0];

        foreach ($slots as $slot) {
            $record = $allocated->get($slot['ip_address']);
            $status = $record?->status ?? 'available';
            if (isset($counts[$status])) {
                $counts[$status]++;
            }

            $grid[] = [
                'ip_address' => $slot['ip_address'],
                'last_octet' => $slot['last_octet'],
                'status' => $status,
                'id' => $record?->id,
                'label' => $record?->label,
                'device_id' => $record?->device_id,
                'device' => $record?->device,
            ];
        }

        return response()->json([
            'subnet' => $subnet->load('site:id,name,code'),
            'summary' => array_merge(['total' => count($grid)], $counts),
            'grid' => $grid,
        ]);
    }

    public function destroy(Subnet $subnet): JsonResponse
    {
        $subnet->delete();

        return response()->json(['message' => 'Subnet berhasil dihapus.']);
    }
}
