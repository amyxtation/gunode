<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LibreNmsAlert extends Model
{
    protected $table = 'librenms_alerts';

    protected $fillable = [
        'device_id',
        'external_alert_id',
        'alert_key',
        'severity',
        'rule',
        'message',
        'acknowledged',
        'acknowledged_by',
        'triggered_at',
        'notified_at',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'acknowledged' => 'boolean',
            'triggered_at' => 'datetime',
            'notified_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
