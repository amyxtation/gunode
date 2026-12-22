<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\Topology;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TopologyController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = Topology::with('site:id,name,code')->orderBy('id');

        if ($request->filled('site_id') && $request->query('site_id') !== 'all') {
            $siteId = $request->query('site_id');
            $query->where(function ($q) use ($siteId) {
                $q->whereNull('site_id')->orWhere('site_id', $siteId);
            });
        }

        return response()->json(['data' => $query->get()]);
    }

    /**
     * Returns nodes_json, edges_json, plus live device status for each referenced device (PRD 03).
     */
    public function show(Topology $topology): JsonResponse
    {
        $nodes = $topology->nodes_json ?? [];
        $deviceIds = collect($nodes)
            ->pluck('device_id')
            ->filter()
            ->unique()
            ->values();

        $liveDevices = $deviceIds->isNotEmpty()
            ? Device::with('site:id,name,code')
                ->whereIn('id', $deviceIds)
                ->get()
                ->keyBy('id')
            : collect();

        return response()->json([
            'data' => [
                'id' => $topology->id,
                'site_id' => $topology->site_id,
                'name' => $topology->name,
                'description' => $topology->description,
                'nodes_json' => $topology->nodes_json ?? [],
                'edges_json' => $topology->edges_json ?? [],
                'devices' => $liveDevices,
                'updated_at' => $topology->updated_at,
            ],
        ]);
    }

    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['nullable', 'exists:sites,id'],
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'nodes_json' => ['nullable', 'array'],
            'edges_json' => ['nullable', 'array'],
        ]);

        $topology = Topology::create([
            'site_id' => $validated['site_id'] ?? null,
            'name' => $validated['name'],
            'description' => $validated['description'] ?? null,
            'nodes_json' => $validated['nodes_json'] ?? [],
            'edges_json' => $validated['edges_json'] ?? [],
        ]);

        $audit->record($request->user(), 'create_topology', 'Topology', $topology->id, $topology->name, $request);

        return response()->json(['data' => $topology], 201);
    }

    public function update(Request $request, Topology $topology, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'site_id' => ['nullable', 'exists:sites,id'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'nodes_json' => ['sometimes', 'array'],
            'edges_json' => ['sometimes', 'array'],
        ]);

        $topology->update($validated);

        $audit->record($request->user(), 'save_topology', 'Topology', $topology->id, $topology->name, $request);

        return response()->json(['data' => $topology->fresh()]);
    }

    public function destroy(Request $request, Topology $topology, AuditLogger $audit): JsonResponse
    {
        $name = $topology->name;
        $id = $topology->id;
        $topology->delete();

        $audit->record($request->user(), 'delete_topology', 'Topology', $id, $name, $request);

        return response()->json(['message' => 'Topologi berhasil dihapus.']);
    }
}
