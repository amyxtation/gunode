<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Credential extends Model
{
    protected $fillable = [
        'device_id',
        'access_type',
        'port',
        'username',
        'password_encrypted',
        'notes',
    ];

    /**
     * Never serialize encrypted password in standard API responses (PRD 03).
     */
    protected $hidden = [
        'password_encrypted',
    ];

    protected function casts(): array
    {
        return [
            'port' => 'integer',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
