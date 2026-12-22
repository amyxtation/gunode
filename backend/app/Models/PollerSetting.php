<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Crypt;
use Throwable;

class PollerSetting extends Model
{
    protected $fillable = [
        'base_url',
        'api_token_encrypted',
        'sync_interval_minutes',
        'verify_ssl',
        'last_sync_at',
        'last_sync_ok',
        'last_sync_message',
    ];

    protected $hidden = [
        'api_token_encrypted',
    ];

    protected function casts(): array
    {
        return [
            'sync_interval_minutes' => 'integer',
            'verify_ssl' => 'boolean',
            'last_sync_at' => 'datetime',
            'last_sync_ok' => 'boolean',
        ];
    }

    public static function current(): ?self
    {
        return self::query()->orderBy('id')->first();
    }

    public function decryptedToken(): string
    {
        if (empty($this->api_token_encrypted)) {
            return '';
        }

        try {
            return Crypt::decryptString($this->api_token_encrypted);
        } catch (Throwable) {
            return '';
        }
    }

    public function maskedToken(): string
    {
        $plain = $this->decryptedToken();
        if ($plain === '') {
            return 'Not configured';
        }

        $tail = strlen($plain) >= 4 ? substr($plain, -4) : $plain;

        return '••••••••••••'.$tail;
    }

    /**
     * Ensure LibreNMS API base URL ends with /api/v0 cleanly.
     */
    public static function normalizeApiBaseUrl(string $rawUrl): string
    {
        $clean = rtrim(trim($rawUrl), '/');
        if ($clean === '') {
            return '';
        }

        if (preg_match('#/api/v0$#i', $clean)) {
            return $clean;
        }

        if (preg_match('#/api$#i', $clean)) {
            return $clean.'/v0';
        }

        return $clean.'/api/v0';
    }
}
