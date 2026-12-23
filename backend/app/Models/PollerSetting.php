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
        // Native poller & thresholds
        'default_snmp_community_encrypted',
        'default_snmp_port',
        'ping_timeout_ms',
        'down_threshold_count',
        'latency_warn_ms',
        'cpu_warn_percent',
        'cpu_crit_percent',
        'mem_warn_percent',
        'mem_crit_percent',
        'retention_days',
        // Email (SMTP) notifications
        'notify_email_enabled',
        'smtp_host',
        'smtp_port',
        'smtp_encryption',
        'smtp_username',
        'smtp_password_encrypted',
        'smtp_from_address',
        'smtp_from_name',
        'alert_email_recipients',
        // WhatsApp notifications
        'notify_whatsapp_enabled',
        'whatsapp_provider',
        'whatsapp_api_url',
        'whatsapp_api_token_encrypted',
        'whatsapp_targets',
        'whatsapp_session',
        'notify_on_recovery',
    ];

    protected $hidden = [
        'api_token_encrypted',
        'default_snmp_community_encrypted',
        'smtp_password_encrypted',
        'whatsapp_api_token_encrypted',
    ];

    protected function casts(): array
    {
        return [
            'sync_interval_minutes' => 'integer',
            'verify_ssl' => 'boolean',
            'last_sync_at' => 'datetime',
            'last_sync_ok' => 'boolean',
            'default_snmp_port' => 'integer',
            'ping_timeout_ms' => 'integer',
            'down_threshold_count' => 'integer',
            'latency_warn_ms' => 'integer',
            'cpu_warn_percent' => 'integer',
            'cpu_crit_percent' => 'integer',
            'mem_warn_percent' => 'integer',
            'mem_crit_percent' => 'integer',
            'retention_days' => 'integer',
            'notify_email_enabled' => 'boolean',
            'smtp_port' => 'integer',
            'notify_whatsapp_enabled' => 'boolean',
            'notify_on_recovery' => 'boolean',
        ];
    }

    public static function currentOrCreate(): self
    {
        $existing = self::query()->orderBy('id')->first();
        if ($existing) {
            return $existing;
        }

        return self::create([
            'base_url' => null,
            'sync_interval_minutes' => 1,
            'default_snmp_port' => 161,
            'ping_timeout_ms' => 1500,
            'down_threshold_count' => 2,
            'latency_warn_ms' => 100,
            'cpu_warn_percent' => 80,
            'cpu_crit_percent' => 95,
            'mem_warn_percent' => 80,
            'mem_crit_percent' => 95,
            'retention_days' => 30,
            'smtp_port' => 587,
            'smtp_encryption' => 'tls',
            'smtp_from_name' => 'Gunode Alerts',
            'whatsapp_provider' => 'fonnte',
            'notify_on_recovery' => true,
        ]);
    }

    public static function decryptField(?string $cipher): string
    {
        if (empty($cipher)) {
            return '';
        }

        try {
            return Crypt::decryptString($cipher);
        } catch (Throwable) {
            return '';
        }
    }

    public static function maskSecret(string $plain): string
    {
        if ($plain === '') {
            return 'Not configured';
        }
        $tail = strlen($plain) >= 3 ? substr($plain, -3) : $plain;

        return '••••••••'.$tail;
    }

    public function decryptedSnmpCommunity(): string
    {
        $val = self::decryptField($this->default_snmp_community_encrypted);

        return $val !== '' ? $val : 'public';
    }

    public function decryptedSmtpPassword(): string
    {
        return self::decryptField($this->smtp_password_encrypted);
    }

    public function decryptedWhatsappToken(): string
    {
        return self::decryptField($this->whatsapp_api_token_encrypted);
    }

    /**
     * Safe API serialization (never leaks encrypted secrets).
     *
     * @return array<string, mixed>
     */
    public function toSafeArray(): array
    {
        $snmpPlain = self::decryptField($this->default_snmp_community_encrypted);
        $smtpPass = $this->decryptedSmtpPassword();
        $waToken = $this->decryptedWhatsappToken();

        return [
            'engine' => 'native',
            'sync_interval_minutes' => $this->sync_interval_minutes,
            'default_snmp_port' => $this->default_snmp_port,
            'default_snmp_community_configured' => $snmpPlain !== '',
            'default_snmp_community_masked' => $snmpPlain !== '' ? self::maskSecret($snmpPlain) : 'public (default)',
            'ping_timeout_ms' => $this->ping_timeout_ms,
            'down_threshold_count' => $this->down_threshold_count,
            'latency_warn_ms' => $this->latency_warn_ms,
            'cpu_warn_percent' => $this->cpu_warn_percent,
            'cpu_crit_percent' => $this->cpu_crit_percent,
            'mem_warn_percent' => $this->mem_warn_percent,
            'mem_crit_percent' => $this->mem_crit_percent,
            'retention_days' => $this->retention_days,
            'last_sync_at' => $this->last_sync_at?->toIso8601String(),
            'last_sync_ok' => $this->last_sync_ok,
            'last_sync_message' => $this->last_sync_message,
            // Email (SMTP)
            'notify_email_enabled' => (bool) $this->notify_email_enabled,
            'smtp_host' => $this->smtp_host ?? '',
            'smtp_port' => $this->smtp_port ?? 587,
            'smtp_encryption' => $this->smtp_encryption ?? 'tls',
            'smtp_username' => $this->smtp_username ?? '',
            'smtp_password_configured' => $smtpPass !== '',
            'smtp_password_masked' => self::maskSecret($smtpPass),
            'smtp_from_address' => $this->smtp_from_address ?? '',
            'smtp_from_name' => $this->smtp_from_name ?? 'Gunode Alerts',
            'alert_email_recipients' => $this->alert_email_recipients ?? '',
            // WhatsApp
            'notify_whatsapp_enabled' => (bool) $this->notify_whatsapp_enabled,
            'whatsapp_provider' => $this->whatsapp_provider ?? 'fonnte',
            'whatsapp_api_url' => $this->whatsapp_api_url ?? '',
            'whatsapp_token_configured' => $waToken !== '',
            'whatsapp_token_masked' => self::maskSecret($waToken),
            'whatsapp_targets' => $this->whatsapp_targets ?? '',
            'whatsapp_session' => $this->whatsapp_session ?? '',
            'notify_on_recovery' => (bool) $this->notify_on_recovery,
        ];
    }
}
