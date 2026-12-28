<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Site extends Model
{
    protected $fillable = [
        'name',
        'code',
        'address',
        'description',
        'network_provider',
        'bandwidth_mbps',
        'bandwidth_type',
        'gateway_ip',
        'gateway_status',
        'public_ip',
        'providers_json',
        'uplink_status',
        'uplink_label',
        'latency_ms',
    ];

    protected function casts(): array
    {
        return [
            'bandwidth_mbps' => 'float',
            'latency_ms' => 'float',
            'providers_json' => 'array',
        ];
    }

    public function subnets(): HasMany
    {
        return $this->hasMany(Subnet::class);
    }

    public function devices(): HasMany
    {
        return $this->hasMany(Device::class);
    }

    public function topologies(): HasMany
    {
        return $this->hasMany(Topology::class);
    }
}
