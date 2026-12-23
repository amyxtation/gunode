<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Per-interface discovered state & 64-bit octet counters
        Schema::create('device_interfaces', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->unsignedBigInteger('if_index');
            $table->string('name', 160);
            $table->string('alias', 255)->nullable();
            $table->string('admin_status', 20)->default('up');
            $table->string('oper_status', 20)->default('down');
            $table->unsignedInteger('speed_mbps')->default(0);
            $table->decimal('last_in_octets', 24, 0)->default(0);
            $table->decimal('last_out_octets', 24, 0)->default(0);
            $table->decimal('in_mbps', 10, 2)->default(0);
            $table->decimal('out_mbps', 10, 2)->default(0);
            $table->timestampTz('polled_at')->nullable();
            $table->timestampsTz();

            $table->unique(['device_id', 'if_index'], 'uq_device_interfaces_dev_idx');
            $table->index(['device_id', 'oper_status'], 'idx_device_interfaces_dev_oper');
        });

        // 2. Per-interface historical traffic time-series
        Schema::create('device_interface_snapshots', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->unsignedBigInteger('if_index');
            $table->string('oper_status', 20)->default('up');
            $table->decimal('in_mbps', 10, 2)->default(0);
            $table->decimal('out_mbps', 10, 2)->default(0);
            $table->timestampTz('polled_at');

            $table->index(['device_id', 'if_index', 'polled_at'], 'idx_if_snap_dev_idx_time');
            $table->index(['polled_at'], 'idx_if_snap_polled_at');
        });

        // 3. Add raw CPU tick counters to device_interface_counters for accurate Linux/Synology CPU % delta
        Schema::table('device_interface_counters', function (Blueprint $table) {
            $table->decimal('cpu_busy_ticks', 24, 0)->nullable()->after('total_out_octets');
            $table->decimal('cpu_total_ticks', 24, 0)->nullable()->after('cpu_busy_ticks');
        });

        // 4. Switch default SNMP polling interval to 1 minute
        DB::table('poller_settings')
            ->where('sync_interval_minutes', 2)
            ->update(['sync_interval_minutes' => 1]);
    }

    public function down(): void
    {
        Schema::table('device_interface_counters', function (Blueprint $table) {
            $table->dropColumn(['cpu_busy_ticks', 'cpu_total_ticks']);
        });

        Schema::dropIfExists('device_interface_snapshots');
        Schema::dropIfExists('device_interfaces');
    }
};
