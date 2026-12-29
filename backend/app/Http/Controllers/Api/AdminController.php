<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AdminController extends Controller
{
    public function users(): JsonResponse
    {
        $users = User::select(['id', 'name', 'username', 'email', 'role', 'created_at', 'updated_at'])
            ->orderBy('id')
            ->get();

        return response()->json(['data' => $users]);
    }

    /**
     * Admin & Operator may create users.
     * Operators cannot elevate privileges by creating Admin accounts.
     */
    public function storeUser(Request $request, AuditLogger $audit): JsonResponse
    {
        $actor = $request->user();
        $allowedRoles = $actor->isAdmin()
            ? ['admin', 'operator', 'viewer']
            : ['operator', 'viewer'];

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'username' => ['required', 'string', 'min:3', 'max:60', 'regex:/^[a-zA-Z0-9._-]+$/', 'unique:users,username'],
            'email' => ['nullable', 'email', 'unique:users,email'],
            'password' => ['required', 'string', 'min:6'],
            'role' => ['required', Rule::in($allowedRoles)],
        ], [
            'username.regex' => 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau strip.',
            'role.in' => 'Role Operator tidak diizinkan membuat akun dengan role Admin.',
        ]);

        $user = User::create([
            'name' => trim($validated['name']),
            'username' => strtolower(trim($validated['username'])),
            'email' => ! empty($validated['email']) ? trim($validated['email']) : null,
            'password' => Hash::make($validated['password']),
            'role' => $validated['role'],
        ]);

        $audit->record($actor, 'create_user', 'User', $user->id, "{$user->name} (@{$user->username})", $request);

        return response()->json(['data' => $user], 201);
    }

    /**
     * Admin ONLY: edit user profile, username, role, or password.
     */
    public function updateUser(Request $request, User $user, AuditLogger $audit): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'username' => [
                'sometimes',
                'required',
                'string',
                'min:3',
                'max:60',
                'regex:/^[a-zA-Z0-9._-]+$/',
                Rule::unique('users', 'username')->ignore($user->id),
            ],
            'email' => ['sometimes', 'nullable', 'email', Rule::unique('users', 'email')->ignore($user->id)],
            'role' => ['sometimes', 'required', Rule::in(['admin', 'operator', 'viewer'])],
            'password' => ['sometimes', 'nullable', 'string', 'min:6'],
        ]);

        if (isset($validated['role']) && $request->user()->id === $user->id && $validated['role'] !== 'admin') {
            throw ValidationException::withMessages([
                'role' => ['You cannot demote your own active Admin account.'],
            ]);
        }

        if (isset($validated['username'])) {
            $validated['username'] = strtolower(trim($validated['username']));
        }
        if (array_key_exists('email', $validated) && $validated['email'] === '') {
            $validated['email'] = null;
        }
        if (! empty($validated['password'])) {
            $validated['password'] = Hash::make($validated['password']);
        } else {
            unset($validated['password']);
        }

        $user->update($validated);
        $fresh = $user->fresh();

        $audit->record($request->user(), 'update_user', 'User', $fresh->id, "{$fresh->name} (@{$fresh->username})", $request);

        return response()->json(['data' => $fresh]);
    }

    /**
     * Admin ONLY: delete user (cannot delete self).
     */
    public function destroyUser(Request $request, User $user, AuditLogger $audit): JsonResponse
    {
        if ($request->user()->id === $user->id) {
            throw ValidationException::withMessages([
                'user' => ['Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif.'],
            ]);
        }

        $label = "{$user->name} (@{$user->username})";
        $id = $user->id;
        $user->tokens()->delete();
        $user->delete();

        $audit->record($request->user(), 'delete_user', 'User', $id, $label, $request);

        return response()->json(['message' => 'Pengguna berhasil dihapus.']);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $query = AuditLog::with('user:id,name,username,email,role')
            ->orderByDesc('created_at');

        if ($request->filled('target_type')) {
            $query->where('target_type', $request->query('target_type'));
        }
        if ($request->filled('action')) {
            $query->where('action', $request->query('action'));
        }

        $limit = min(200, max(10, (int) $request->query('limit', 100)));

        return response()->json(['data' => $query->limit($limit)->get()]);
    }
}
