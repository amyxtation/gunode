<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sites', function (Blueprint $table) {
            $table->json('providers_json')->nullable()->after('public_ip');
        });

        // Backfill existing single-provider sites into providers_json
        $sites = DB::table('sites')->get();
        foreach ($sites as $site) {
            $hasAny = ! empty($site->network_provider)
                || $site->bandwidth_mbps !== null
                || ! empty($site->gateway_ip)
                || ! empty($site->public_ip);

            if ($hasAny) {
                $providers = [[
                    'name' => $site->network_provider ?? ($site->uplink_label ?? ''),
                    'bandwidth_mbps' => $site->bandwidth_mbps !== null ? (float) $site->bandwidth_mbps : null,
                    'bandwidth_type' => $site->bandwidth_type ?? 'Dedicated',
                    'gateway_ip' => $site->gateway_ip ?? null,
                    'gateway_status' => $site->gateway_status ?? 'unknown',
                    'latency_ms' => $site->latency_ms !== null ? (float) $site->latency_ms : null,
                    'public_ip' => $site->public_ip ?? null,
                ]];

                DB::table('sites')
                    ->where('id', $site->id)
                    ->update(['providers_json' => json_encode($providers)]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('sites', function (Blueprint $table) {
            $table->dropColumn('providers_json');
        });
    }
};
