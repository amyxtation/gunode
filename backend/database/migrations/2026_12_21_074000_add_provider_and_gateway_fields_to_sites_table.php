<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $isPgsql = DB::getDriverName() === 'pgsql';

        Schema::table('sites', function (Blueprint $table) {
            $table->string('network_provider')->nullable()->after('description');
            $table->decimal('bandwidth_mbps', 10, 2)->nullable()->after('network_provider');
            $table->string('bandwidth_type', 30)->nullable()->after('bandwidth_mbps');
            $table->string('gateway_ip', 64)->nullable()->after('bandwidth_type');
            $table->string('gateway_status', 20)->default('unknown')->after('gateway_ip');
            $table->string('public_ip', 64)->nullable()->after('gateway_status');
        });

        if ($isPgsql) {
            DB::statement('ALTER TABLE sites ALTER COLUMN gateway_ip TYPE inet USING gateway_ip::inet');
            DB::statement('ALTER TABLE sites ALTER COLUMN public_ip TYPE inet USING public_ip::inet');
            DB::statement("ALTER TABLE sites ADD CONSTRAINT ck_sites_bandwidth_type CHECK (bandwidth_type IS NULL OR bandwidth_type IN ('Broadband', 'Dedicated', 'Local Loop'))");
            DB::statement("ALTER TABLE sites ADD CONSTRAINT ck_sites_gateway_status CHECK (gateway_status IN ('online', 'timeout', 'unknown'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE sites DROP CONSTRAINT IF EXISTS ck_sites_bandwidth_type');
            DB::statement('ALTER TABLE sites DROP CONSTRAINT IF EXISTS ck_sites_gateway_status');
        }

        Schema::table('sites', function (Blueprint $table) {
            $table->dropColumn([
                'network_provider',
                'bandwidth_mbps',
                'bandwidth_type',
                'gateway_ip',
                'gateway_status',
                'public_ip',
            ]);
        });
    }
};
