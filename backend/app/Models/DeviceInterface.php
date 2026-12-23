<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeviceInterface extends Model
{
    protected $fillable = [
        'device_id',
        'if_index',
        'name',
        'alias',
        'admin_status',
        'oper_status',
        'speed_mbps',
        'last_in_octets',
        'last_out_octets',
        'in_mbps',
        'out_mbps',
        'polled_at',
    ];

    protected function casts(): array
    {
        return [
            'if_index' => 'integer',
            'speed_mbps' => 'integer',
            'in_mbps' => 'float',
            'out_mbps' => 'float',
            'polled_at' => 'datetime',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
