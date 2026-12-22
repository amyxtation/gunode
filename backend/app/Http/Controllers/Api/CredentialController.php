<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Credential;
use App\Models\Device;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\Rule;

class CredentialController extends Controller
{
    /**
     * List all credentials metadata WITHOUT plaintext or encrypted password.
     */
    public function index(Request $request): JsonResponse
    {
        $query = Credential::with('device:id,site_id,name,primary_ip')->orderByDesc('updated_at');

        if ($request->filled('site_id') && $request->query('site_id') !== 'all') {
            $siteId = $request->query('site_id');
            $query->whereHas('device', fn ($q) => $q->where('site_id', $siteId));
        }

        return response()->json(['data' => $query->get()]);
    }

    /**
     * List device credentials metadata WITHOUT plaintext or encrypted password (PRD 03).
     */
    public function indexByDevice(Device $device): JsonResponse
    {
        $credentials = $device->credentials()->orderBy('access_type')->get();

        return response()->json(['data' => $credentials]);
    }

    /**
     * Store new credential with AES-256-CBC encryption via Laravel Crypt (PRD 03).
     */
    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'device_id' => ['required', 'exists:devices,id'],
            'access_type' => ['required', Rule::in(['SSH', 'Winbox', 'WebGUI', 'IPMI', 'SMB/NAS', 'SNMP'])],
            'port' => ['nullable', 'integer', 'between:1,65535'],
            'username' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string'],
            'notes' => ['nullable', 'string'],
        ]);

        $device = Device::findOrFail($validated['device_id']);

        $credential = Credential::create([
            'device_id' => $device->id,
            'access_type' => $validated['access_type'],
            'port' => $validated['port'] ?? null,
            'username' => $validated['username'],
            'password_encrypted' => Crypt::encryptString($validated['password']),
            'notes' => $validated['notes'] ?? null,
        ]);

        $audit->record(
            $request->user(),
            'create_credential',
            'Credential',
            $credential->id,
            "{$device->name} ({$credential->access_type})",
            $request
        );

        return response()->json(['data' => $credential], 201);
    }

    /**
     * Decrypt password and MANDATORILY write to audit_logs (PRD 03 Section 2 & 4).
     */
    public function reveal(Request $request, Credential $credential, AuditLogger $audit): JsonResponse
    {
        $device = $credential->device;
        $action = $request->input('action') === 'copy_password' ? 'copy_password' : 'reveal_password';

        $audit->record(
            $request->user(),
            $action,
            'Credential',
            $credential->id,
            "{$device->name} ({$credential->access_type})",
            $request
        );

        $decrypted = Crypt::decryptString($credential->password_encrypted);

        return response()->json([
            'id' => $credential->id,
            'device_id' => $credential->device_id,
            'access_type' => $credential->access_type,
            'username' => $credential->username,
            'password' => $decrypted,
            'audited' => true,
        ]);
    }

    public function destroy(Request $request, Credential $credential, AuditLogger $audit): JsonResponse
    {
        $deviceName = $credential->device?->name ?? 'Device';
        $label = "{$deviceName} ({$credential->access_type})";
        $id = $credential->id;
        $credential->delete();

        $audit->record($request->user(), 'delete_credential', 'Credential', $id, $label, $request);

        return response()->json(['message' => 'Kredensial berhasil dihapus.']);
    }
}
