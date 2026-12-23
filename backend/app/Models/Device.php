<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\Crypt;
use Throwable;

class Device extends Model
{
    protected $fillable = [
        'site_id',
        'name',
        'type',
        'vendor',
        'model',
        'serial_number',
        'primary_ip',
        'monitor_mode',
        'snmp_community_encrypted',
        'snmp_port',
        'tcp_port',
        'librenms_device_id',
        'status',
        'consecutive_failures',
        'last_polled_at',
        'uptime_text',
        'notes',
    ];

    protected $hidden = [
        'snmp_community_encrypted',
    ];

    protected $appends = [
        'has_custom_snmp_community',
    ];

    protected function casts(): array
    {
        return [
            'snmp_port' => 'integer',
            'tcp_port' => 'integer',
            'consecutive_failures' => 'integer',
            'librenms_device_id' => 'integer',
            'last_polled_at' => 'datetime',
        ];
    }

    public function getHasCustomSnmpCommunityAttribute(): bool
    {
        return ! empty($this->snmp_community_encrypted);
    }

    public function decryptedSnmpCommunity(): ?string
    {
        if (empty($this->snmp_community_encrypted)) {
            return null;
        }

        try {
            $plain = Crypt::decryptString($this->snmp_community_encrypted);

            return $plain !== '' ? $plain : null;
        } catch (Throwable) {
            return null;
        }
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }

    public function ipAddresses(): HasMany
    {
        return $this->hasMany(IpAddress::class);
    }

    public function credentials(): HasMany
    {
        return $this->hasMany(Credential::class);
    }

    public function telemetrySnapshots(): HasMany
    {
        return $this->hasMany(DeviceTelemetrySnapshot::class);
    }

    public function latestTelemetry(): HasOne
    {
        return $this->hasOne(DeviceTelemetrySnapshot::class)->latestOfMany('polled_at');
    }

    public function interfaceCounter(): HasOne
    {
        return $this->hasOne(DeviceInterfaceCounter::class);
    }

    public function interfaces(): HasMany
    {
        return $this->hasMany(DeviceInterface::class)->orderBy('if_index');
    }

    public function interfaceSnapshots(): HasMany
    {
        return $this->hasMany(DeviceInterfaceSnapshot::class);
    }

    public function alerts(): HasMany
    {
        return $this->hasMany(LibreNmsAlert::class);
    }
}
