<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeviceInterfaceSnapshot extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'device_id',
        'if_index',
        'oper_status',
        'in_mbps',
        'out_mbps',
        'polled_at',
    ];

    protected function casts(): array
    {
        return [
            'if_index' => 'integer',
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
