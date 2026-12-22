<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class IpAddress extends Model
{
    protected $fillable = [
        'subnet_id',
        'device_id',
        'ip_address',
        'status',
        'label',
    ];

    public function subnet(): BelongsTo
    {
        return $this->belongsTo(Subnet::class);
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
