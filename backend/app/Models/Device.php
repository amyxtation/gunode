<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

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
        'librenms_device_id',
        'status',
        'last_polled_at',
        'uptime_text',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'librenms_device_id' => 'integer',
            'last_polled_at' => 'datetime',
        ];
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

    public function alerts(): HasMany
    {
        return $this->hasMany(LibreNmsAlert::class);
    }
}
