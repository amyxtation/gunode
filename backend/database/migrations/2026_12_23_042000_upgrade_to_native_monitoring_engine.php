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

        // 1. Add native monitoring config columns to devices
        Schema::table('devices', function (Blueprint $table) {
            $table->string('monitor_mode', 20)->default('icmp')->after('primary_ip');
            $table->text('snmp_community_encrypted')->nullable()->after('monitor_mode');
            $table->unsignedSmallInteger('snmp_port')->default(161)->after('snmp_community_encrypted');
            $table->unsignedSmallInteger('tcp_port')->nullable()->after('snmp_port');
            $table->unsignedSmallInteger('consecutive_failures')->default(0)->after('status');
        });

        if ($isPgsql) {
            DB::statement("ALTER TABLE devices ADD CONSTRAINT ck_devices_monitor_mode CHECK (monitor_mode IN ('icmp', 'icmp_snmp', 'tcp', 'disabled'))");
        }

        // Default network infrastructure devices to icmp_snmp; general hosts/ping devices stay icmp
        DB::table('devices')
            ->whereIn('type', ['router', 'switch', 'firewall', 'nas', 'ap'])
            ->update(['monitor_mode' => 'icmp_snmp']);

        // 2. Create 64-bit interface traffic counter cache for Mbps delta calculation
        Schema::create('device_interface_counters', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->unique()->constrained('devices')->cascadeOnDelete();
            $table->decimal('total_in_octets', 24, 0)->default(0);
            $table->decimal('total_out_octets', 24, 0)->default(0);
            $table->timestampTz('polled_at');
            $table->timestampsTz();
        });

        // 3. Upgrade poller_settings into Native Monitoring + Email/WhatsApp Notification settings
        Schema::table('poller_settings', function (Blueprint $table) {
            $table->string('base_url', 255)->nullable()->change();

            // Native Poller defaults & thresholds
            $table->text('default_snmp_community_encrypted')->nullable();
            $table->unsignedSmallInteger('default_snmp_port')->default(161);
            $table->unsignedSmallInteger('ping_timeout_ms')->default(1500);
            $table->unsignedSmallInteger('down_threshold_count')->default(2);
            $table->unsignedSmallInteger('latency_warn_ms')->default(100);
            $table->unsignedSmallInteger('cpu_warn_percent')->default(80);
            $table->unsignedSmallInteger('cpu_crit_percent')->default(95);
            $table->unsignedSmallInteger('mem_warn_percent')->default(80);
            $table->unsignedSmallInteger('mem_crit_percent')->default(95);
            $table->unsignedSmallInteger('retention_days')->default(30);

            // Email (SMTP) Alert Notification
            $table->boolean('notify_email_enabled')->default(false);
            $table->string('smtp_host', 255)->nullable();
            $table->unsignedSmallInteger('smtp_port')->default(587);
            $table->string('smtp_encryption', 10)->default('tls');
            $table->string('smtp_username', 255)->nullable();
            $table->text('smtp_password_encrypted')->nullable();
            $table->string('smtp_from_address', 255)->nullable();
            $table->string('smtp_from_name', 120)->default('Gunode Alerts');
            $table->text('alert_email_recipients')->nullable();

            // WhatsApp Chat Alert Notification
            $table->boolean('notify_whatsapp_enabled')->default(false);
            $table->string('whatsapp_provider', 30)->default('fonnte');
            $table->string('whatsapp_api_url', 255)->nullable();
            $table->text('whatsapp_api_token_encrypted')->nullable();
            $table->text('whatsapp_targets')->nullable();
            $table->string('whatsapp_session', 100)->nullable();
            $table->boolean('notify_on_recovery')->default(true);
        });

        // 4. Add native rule deduplication key & notification timestamp to alerts table
        Schema::table('librenms_alerts', function (Blueprint $table) {
            $table->string('alert_key', 120)->nullable()->after('external_alert_id');
            $table->timestampTz('notified_at')->nullable()->after('triggered_at');
            $table->index(['device_id', 'alert_key', 'resolved_at'], 'idx_alerts_device_key_open');
        });
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE devices DROP CONSTRAINT IF EXISTS ck_devices_monitor_mode');
        }

        Schema::table('librenms_alerts', function (Blueprint $table) {
            $table->dropIndex('idx_alerts_device_key_open');
            $table->dropColumn(['alert_key', 'notified_at']);
        });

        Schema::table('poller_settings', function (Blueprint $table) {
            $table->dropColumn([
                'default_snmp_community_encrypted',
                'default_snmp_port',
                'ping_timeout_ms',
                'down_threshold_count',
                'latency_warn_ms',
                'cpu_warn_percent',
                'cpu_crit_percent',
                'mem_warn_percent',
                'mem_crit_percent',
                'retention_days',
                'notify_email_enabled',
                'smtp_host',
                'smtp_port',
                'smtp_encryption',
                'smtp_username',
                'smtp_password_encrypted',
                'smtp_from_address',
                'smtp_from_name',
                'alert_email_recipients',
                'notify_whatsapp_enabled',
                'whatsapp_provider',
                'whatsapp_api_url',
                'whatsapp_api_token_encrypted',
                'whatsapp_targets',
                'whatsapp_session',
                'notify_on_recovery',
            ]);
        });

        Schema::dropIfExists('device_interface_counters');

        Schema::table('devices', function (Blueprint $table) {
            $table->dropColumn([
                'monitor_mode',
                'snmp_community_encrypted',
                'snmp_port',
                'tcp_port',
                'consecutive_failures',
            ]);
        });
    }
};
