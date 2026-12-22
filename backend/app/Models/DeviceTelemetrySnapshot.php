<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeviceTelemetrySnapshot extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'device_id',
        'os',
        'snmp_status',
        'ping_ms',
        'cpu_percent',
        'mem_percent',
        'ports_up',
        'ports_total',
        'traffic_in_mbps',
        'traffic_out_mbps',
        'polled_at',
    ];

    protected function casts(): array
    {
        return [
            'ping_ms' => 'float',
            'cpu_percent' => 'integer',
            'mem_percent' => 'integer',
            'ports_up' => 'integer',
            'ports_total' => 'integer',
            'traffic_in_mbps' => 'float',
            'traffic_out_mbps' => 'float',
            'polled_at' => 'datetime',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
