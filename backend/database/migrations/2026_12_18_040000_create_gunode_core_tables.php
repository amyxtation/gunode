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

        if ($isPgsql) {
            DB::statement("ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_role");
            DB::statement("ALTER TABLE users ADD CONSTRAINT ck_users_role CHECK (role IN ('admin', 'operator', 'viewer'))");
        }

        // 1. sites
        Schema::create('sites', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('code', 50)->unique();
            $table->text('address')->nullable();
            $table->text('description')->nullable();
            $table->string('uplink_status', 20)->default('online');
            $table->string('uplink_label')->nullable();
            $table->decimal('latency_ms', 8, 2)->nullable();
            $table->timestamps();
        });

        // 2. subnets (IPAM Network Blocks)
        Schema::create('subnets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('site_id')->constrained('sites')->cascadeOnDelete();
            $table->string('name');
            $table->integer('vlan_id')->nullable();
            $table->string('cidr', 64)->unique();
            $table->string('gateway', 64)->nullable();
            $table->string('dns_servers')->nullable();
            $table->text('description')->nullable();
            $table->timestamps();

            $table->index('site_id');
        });

        if ($isPgsql) {
            DB::statement('ALTER TABLE subnets ALTER COLUMN cidr TYPE cidr USING cidr::cidr');
            DB::statement('ALTER TABLE subnets ALTER COLUMN gateway TYPE inet USING gateway::inet');
            DB::statement('ALTER TABLE subnets ADD CONSTRAINT excl_subnets_no_cidr_overlap EXCLUDE USING gist (cidr inet_ops WITH &&)');
            DB::statement('ALTER TABLE subnets ADD CONSTRAINT ck_subnets_gateway_in_cidr CHECK (gateway IS NULL OR (gateway << cidr AND masklen(gateway) = 32))');
        }

        // 3. devices
        Schema::create('devices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('site_id')->constrained('sites')->cascadeOnDelete();
            $table->string('name');
            $table->string('type', 30);
            $table->string('vendor', 100)->nullable();
            $table->string('model', 150)->nullable();
            $table->string('serial_number', 150)->nullable();
            $table->string('primary_ip', 64)->nullable();
            $table->integer('librenms_device_id')->nullable()->unique();
            $table->string('status', 20)->default('unknown');
            $table->timestampTz('last_polled_at')->nullable();
            $table->string('uptime_text', 100)->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index('site_id');
            $table->index(['site_id', 'status']);
        });

        if ($isPgsql) {
            DB::statement('ALTER TABLE devices ALTER COLUMN primary_ip TYPE inet USING primary_ip::inet');
            DB::statement("ALTER TABLE devices ADD CONSTRAINT ck_devices_type CHECK (type IN ('router', 'switch', 'server', 'nas', 'ap', 'firewall'))");
            DB::statement("ALTER TABLE devices ADD CONSTRAINT ck_devices_status CHECK (status IN ('up', 'down', 'unknown'))");
        }

        // 4. ip_addresses
        Schema::create('ip_addresses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('subnet_id')->constrained('subnets')->cascadeOnDelete();
            $table->foreignId('device_id')->nullable()->constrained('devices')->nullOnDelete();
            $table->string('ip_address', 64)->unique();
            $table->string('status', 20)->default('used');
            $table->string('label')->nullable();
            $table->timestamps();

            $table->index('subnet_id');
            $table->index(['subnet_id', 'status']);
        });

        if ($isPgsql) {
            DB::statement('ALTER TABLE ip_addresses ALTER COLUMN ip_address TYPE inet USING ip_address::inet');
            DB::statement("ALTER TABLE ip_addresses ADD CONSTRAINT ck_ip_addresses_status CHECK (status IN ('available', 'used', 'reserved', 'dhcp'))");
            DB::statement('ALTER TABLE ip_addresses ADD CONSTRAINT ck_ip_addresses_host_mask CHECK (masklen(ip_address) = 32)');

            DB::unprepared(<<<'SQL'
                CREATE OR REPLACE FUNCTION fn_validate_ip_in_subnet()
                RETURNS TRIGGER AS $$
                DECLARE
                    v_cidr CIDR;
                BEGIN
                    SELECT cidr INTO v_cidr FROM subnets WHERE id = NEW.subnet_id;
                    IF v_cidr IS NULL THEN
                        RAISE EXCEPTION 'Subnet ID % does not exist', NEW.subnet_id
                            USING ERRCODE = 'foreign_key_violation';
                    END IF;
                    IF NOT (NEW.ip_address << v_cidr) THEN
                        RAISE EXCEPTION 'IP address % is outside parent subnet CIDR %', NEW.ip_address, v_cidr
                            USING ERRCODE = 'check_violation';
                    END IF;
                    IF family(v_cidr) = 4 AND masklen(v_cidr) <= 30 THEN
                        IF host(NEW.ip_address) = host(network(v_cidr)) THEN
                            RAISE EXCEPTION 'IP address % cannot be the network address of %', NEW.ip_address, v_cidr
                                USING ERRCODE = 'check_violation';
                        END IF;
                        IF host(NEW.ip_address) = host(broadcast(v_cidr)) THEN
                            RAISE EXCEPTION 'IP address % cannot be the broadcast address of %', NEW.ip_address, v_cidr
                                USING ERRCODE = 'check_violation';
                        END IF;
                    END IF;
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;

                DROP TRIGGER IF EXISTS trg_ip_addresses_validate_cidr ON ip_addresses;
                CREATE TRIGGER trg_ip_addresses_validate_cidr
                    BEFORE INSERT OR UPDATE OF subnet_id, ip_address ON ip_addresses
                    FOR EACH ROW EXECUTE FUNCTION fn_validate_ip_in_subnet();
            SQL);
        }

        // 5. credentials
        Schema::create('credentials', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->string('access_type', 30);
            $table->integer('port')->nullable();
            $table->string('username');
            $table->text('password_encrypted');
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index('device_id');
        });

        // 6. topologies
        Schema::create('topologies', function (Blueprint $table) {
            $table->id();
            $table->foreignId('site_id')->nullable()->constrained('sites')->cascadeOnDelete();
            $table->string('name');
            $table->text('description')->nullable();
            $table->jsonb('nodes_json');
            $table->jsonb('edges_json');
            $table->timestamps();

            $table->index('site_id');
        });

        if ($isPgsql) {
            DB::statement('CREATE INDEX IF NOT EXISTS idx_topologies_nodes_gin ON topologies USING gin (nodes_json)');
            DB::statement('CREATE INDEX IF NOT EXISTS idx_topologies_edges_gin ON topologies USING gin (edges_json)');
        }

        // 7. audit_logs
        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 60);
            $table->string('target_type', 60);
            $table->unsignedBigInteger('target_id')->nullable();
            $table->string('target_name')->nullable();
            $table->string('ip_address', 64);
            $table->timestampTz('created_at')->useCurrent();

            $table->index('user_id');
            $table->index('created_at');
            $table->index(['target_type', 'target_id']);
        });

        if ($isPgsql) {
            DB::statement('ALTER TABLE audit_logs ALTER COLUMN ip_address TYPE inet USING ip_address::inet');
        }

        // 8. device_telemetry_snapshots (LibreNMS Mirror & Minimalist Graphs)
        Schema::create('device_telemetry_snapshots', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->string('os', 100)->nullable();
            $table->string('snmp_status', 20)->default('ok');
            $table->decimal('ping_ms', 8, 2)->nullable();
            $table->unsignedSmallInteger('cpu_percent')->default(0);
            $table->unsignedSmallInteger('mem_percent')->default(0);
            $table->unsignedInteger('ports_up')->default(0);
            $table->unsignedInteger('ports_total')->default(0);
            $table->decimal('traffic_in_mbps', 10, 2)->default(0);
            $table->decimal('traffic_out_mbps', 10, 2)->default(0);
            $table->timestampTz('polled_at')->useCurrent();

            $table->index(['device_id', 'polled_at']);
        });

        // 9. librenms_alerts
        Schema::create('librenms_alerts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->integer('external_alert_id')->nullable()->unique();
            $table->string('severity', 20);
            $table->string('rule');
            $table->text('message');
            $table->boolean('acknowledged')->default(false);
            $table->foreignId('acknowledged_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('triggered_at')->useCurrent();
            $table->timestampTz('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['device_id', 'triggered_at']);
        });

        // Operational PostgreSQL Views
        if ($isPgsql) {
            DB::unprepared(<<<'SQL'
                CREATE OR REPLACE VIEW v_site_health_summary AS
                SELECT
                    s.id AS site_id,
                    s.code,
                    s.name,
                    s.uplink_status,
                    s.uplink_label,
                    s.latency_ms,
                    COUNT(d.id)::INT AS total_devices,
                    COUNT(d.id) FILTER (WHERE d.status = 'up')::INT AS online_devices,
                    COUNT(d.id) FILTER (WHERE d.status = 'down')::INT AS offline_devices,
                    (SELECT COUNT(*)::INT FROM subnets sub WHERE sub.site_id = s.id) AS total_subnets
                FROM sites s
                LEFT JOIN devices d ON d.site_id = s.id
                GROUP BY s.id;

                CREATE OR REPLACE VIEW v_subnet_utilization AS
                SELECT
                    sub.id AS subnet_id,
                    sub.site_id,
                    sub.name,
                    sub.vlan_id,
                    sub.cidr,
                    sub.gateway,
                    CASE
                        WHEN family(sub.cidr) = 4 AND masklen(sub.cidr) <= 30
                            THEN (POWER(2, 32 - masklen(sub.cidr))::BIGINT - 2)
                        ELSE 1
                    END AS usable_capacity,
                    COUNT(ip.id) FILTER (WHERE ip.status = 'used')::INT AS used_count,
                    COUNT(ip.id) FILTER (WHERE ip.status = 'reserved')::INT AS reserved_count,
                    COUNT(ip.id) FILTER (WHERE ip.status = 'dhcp')::INT AS dhcp_count
                FROM subnets sub
                LEFT JOIN ip_addresses ip ON ip.subnet_id = sub.id
                GROUP BY sub.id;

                CREATE OR REPLACE VIEW v_device_latest_telemetry AS
                SELECT DISTINCT ON (d.id)
                    d.id AS device_id,
                    d.site_id,
                    d.name,
                    d.type,
                    d.primary_ip,
                    d.librenms_device_id,
                    d.status,
                    d.last_polled_at,
                    t.os,
                    t.snmp_status,
                    t.ping_ms,
                    t.cpu_percent,
                    t.mem_percent,
                    t.ports_up,
                    t.ports_total,
                    t.traffic_in_mbps,
                    t.traffic_out_mbps,
                    t.polled_at AS telemetry_polled_at
                FROM devices d
                LEFT JOIN device_telemetry_snapshots t ON t.device_id = d.id
                ORDER BY d.id, t.polled_at DESC NULLS LAST;
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP VIEW IF EXISTS v_device_latest_telemetry');
            DB::statement('DROP VIEW IF EXISTS v_subnet_utilization');
            DB::statement('DROP VIEW IF EXISTS v_site_health_summary');
        }

        Schema::dropIfExists('librenms_alerts');
        Schema::dropIfExists('device_telemetry_snapshots');
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('topologies');
        Schema::dropIfExists('credentials');
        Schema::dropIfExists('ip_addresses');
        Schema::dropIfExists('devices');
        Schema::dropIfExists('subnets');
        Schema::dropIfExists('sites');

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP FUNCTION IF EXISTS fn_validate_ip_in_subnet()');
        }
    }
};
