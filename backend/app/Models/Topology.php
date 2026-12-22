<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Topology extends Model
{
    protected $fillable = [
        'site_id',
        'name',
        'description',
        'nodes_json',
        'edges_json',
    ];

    protected function casts(): array
    {
        return [
            'nodes_json' => 'array',
            'edges_json' => 'array',
        ];
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }
}
