<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\IpAddress;
use App\Models\Site;
use App\Models\Subnet;
use App\Services\CidrService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function summary(Request $request, CidrService $cidrService): JsonResponse
    {
        $siteId = $request->query('site_id');

        $deviceQuery = Device::query()->with('site:id,name,code');
        $subnetQuery = Subnet::query();

        if ($siteId !== null && $siteId !== '' && $siteId !== 'all') {
            $deviceQuery->where('site_id', $siteId);
            $subnetQuery->where('site_id', $siteId);
        }

        $devices = $deviceQuery->get();
        $subnets = $subnetQuery->get();
        $subnetIds = $subnets->pluck('id');

        $totalDevices = $devices->count();
        $onlineDevices = $devices->where('status', 'up')->count();
        $offlineDevices = $devices->where('status', 'down')->count();

        $usedIps = $subnetIds->isNotEmpty()
            ? IpAddress::whereIn('subnet_id', $subnetIds)->where('status', 'used')->count()
            : 0;

        $totalCapacity = $subnets->sum(function (Subnet $subnet) use ($cidrService): int {
            $parsed = $cidrService->parse($subnet->cidr);

            return $parsed['usable_capacity'] ?? 254;
        });

        $ipUtilizationPercent = $totalCapacity > 0
            ? round(($usedIps / $totalCapacity) * 100, 1)
            : 0.0;

        $sitesHealth = Site::withCount([
            'devices as total_devices',
            'devices as online_devices' => fn ($q) => $q->where('status', 'up'),
            'devices as offline_devices' => fn ($q) => $q->where('status', 'down'),
            'subnets as total_subnets',
        ])->orderBy('code')->get();

        $recentIssues = $devices
            ->where('status', 'down')
            ->sortByDesc('last_polled_at')
            ->take(5)
            ->values();

        return response()->json([
            'stats' => [
                'total_devices' => $totalDevices,
                'online_devices' => $onlineDevices,
                'offline_devices' => $offlineDevices,
                'used_ips' => $usedIps,
                'total_ip_capacity' => $totalCapacity,
                'ip_utilization_percent' => $ipUtilizationPercent,
            ],
            'sites_health' => $sitesHealth,
            'recent_issues' => $recentIssues,
        ]);
    }
}
