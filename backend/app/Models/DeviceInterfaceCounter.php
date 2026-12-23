<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeviceInterfaceCounter extends Model
{
    protected $fillable = [
        'device_id',
        'total_in_octets',
        'total_out_octets',
        'cpu_busy_ticks',
        'cpu_total_ticks',
        'polled_at',
    ];

    protected function casts(): array
    {
        return [
            'polled_at' => 'datetime',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
