<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Subnet extends Model
{
    protected $fillable = [
        'site_id',
        'name',
        'vlan_id',
        'cidr',
        'gateway',
        'dns_servers',
        'description',
    ];

    protected function casts(): array
    {
        return [
            'vlan_id' => 'integer',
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
}
