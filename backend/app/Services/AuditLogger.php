<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Http\Request;

class AuditLogger
{
    /**
     * Record sensitive action to audit_logs.
     * IMPORTANT: Never pass plaintext passwords or password_encrypted here (PRD 03).
     */
    public function record(
        ?User $user,
        string $action,
        string $targetType,
        ?int $targetId,
        ?string $targetName,
        ?Request $request = null,
    ): AuditLog {
        $ip = $request?->ip() ?: '127.0.0.1';

        return AuditLog::create([
            'user_id' => $user?->id,
            'action' => $action,
            'target_type' => $targetType,
            'target_id' => $targetId,
            'target_name' => $targetName,
            'ip_address' => $ip,
            'created_at' => now(),
        ]);
    }
}
