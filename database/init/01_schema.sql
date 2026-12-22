-- =============================================================================
-- Gunode — Unified Network Documentation, IPAM & Monitoring Hub
-- PRD 02: PostgreSQL 16 Database Schema, Constraints, Triggers & Views
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Helper Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. users
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(255) NOT NULL,
    username        VARCHAR(60)  NOT NULL,
    email           VARCHAR(255) NULL,
    password        VARCHAR(255) NOT NULL,
    role            VARCHAR(20)  NOT NULL DEFAULT 'viewer',
    remember_token  VARCHAR(100) NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT uq_users_email UNIQUE (email),
    CONSTRAINT ck_users_role CHECK (role IN ('admin', 'operator', 'viewer'))
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. sites
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sites (
    id                BIGSERIAL PRIMARY KEY,
    name              VARCHAR(255)  NOT NULL,
    code              VARCHAR(50)   NOT NULL,
    address           TEXT          NULL,
    description       TEXT          NULL,
    network_provider  VARCHAR(255)  NULL,
    bandwidth_mbps    NUMERIC(10,2) NULL,
    bandwidth_type    VARCHAR(30)   NULL,
    gateway_ip        INET          NULL,
    gateway_status    VARCHAR(20)   NOT NULL DEFAULT 'unknown',
    public_ip         VARCHAR(43)   NULL,
    uplink_status     VARCHAR(20)   NOT NULL DEFAULT 'online',
    uplink_label      VARCHAR(255)  NULL,
    latency_ms        NUMERIC(8,2)  NULL,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_sites_code UNIQUE (code),
    CONSTRAINT ck_sites_bandwidth_type CHECK (bandwidth_type IS NULL OR bandwidth_type IN ('Broadband', 'Dedicated', 'Local Loop')),
    CONSTRAINT ck_sites_gateway_status CHECK (gateway_status IN ('online', 'timeout', 'unknown')),
    CONSTRAINT ck_sites_public_ip_cidr CHECK (public_ip IS NULL OR public_ip ~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])/(3[0-2]|[12]?[0-9])$'),
    CONSTRAINT ck_sites_uplink_status CHECK (uplink_status IN ('online', 'degraded', 'offline')),
    CONSTRAINT ck_sites_latency_nonneg CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

DROP TRIGGER IF EXISTS trg_sites_updated_at ON sites;
CREATE TRIGGER trg_sites_updated_at
    BEFORE UPDATE ON sites
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. subnets (IPAM Network Blocks)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subnets (
    id              BIGSERIAL PRIMARY KEY,
    site_id         BIGINT       NOT NULL,
    name            VARCHAR(255) NOT NULL,
    vlan_id         INT          NULL,
    cidr            CIDR         NOT NULL,
    gateway         INET         NULL,
    dns_servers     VARCHAR(255) NULL,
    description     TEXT         NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_subnets_site
        FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
    CONSTRAINT uq_subnets_cidr UNIQUE (cidr),
    -- Prevent overlapping CIDR blocks natively via PostgreSQL GiST inet_ops
    CONSTRAINT excl_subnets_no_cidr_overlap
        EXCLUDE USING gist (cidr inet_ops WITH &&),
    CONSTRAINT ck_subnets_vlan_range
        CHECK (vlan_id IS NULL OR (vlan_id BETWEEN 1 AND 4094)),
    CONSTRAINT ck_subnets_gateway_in_cidr
        CHECK (gateway IS NULL OR (gateway << cidr AND masklen(gateway) = 32))
);

CREATE INDEX IF NOT EXISTS idx_subnets_site_id ON subnets(site_id);
CREATE INDEX IF NOT EXISTS idx_subnets_vlan_id ON subnets(vlan_id) WHERE vlan_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_subnets_updated_at ON subnets;
CREATE TRIGGER trg_subnets_updated_at
    BEFORE UPDATE ON subnets
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. devices
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS devices (
    id                  BIGSERIAL PRIMARY KEY,
    site_id             BIGINT       NOT NULL,
    name                VARCHAR(255) NOT NULL,
    type                VARCHAR(30)  NOT NULL,
    vendor              VARCHAR(100) NULL,
    model               VARCHAR(150) NULL,
    serial_number       VARCHAR(150) NULL,
    primary_ip          INET         NULL,
    librenms_device_id  INT          NULL,
    status              VARCHAR(20)  NOT NULL DEFAULT 'unknown',
    last_polled_at      TIMESTAMPTZ  NULL,
    uptime_text         VARCHAR(100) NULL,
    notes               TEXT         NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_devices_site
        FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
    CONSTRAINT uq_devices_librenms_id UNIQUE (librenms_device_id),
    CONSTRAINT ck_devices_type
        CHECK (type IN ('router', 'switch', 'server', 'nas', 'ap', 'firewall')),
    CONSTRAINT ck_devices_status
        CHECK (status IN ('up', 'down', 'unknown')),
    CONSTRAINT ck_devices_primary_ip_host
        CHECK (primary_ip IS NULL OR masklen(primary_ip) = 32)
);

-- PRD 02 Section 3: Fast site filtering & LibreNMS API sync lookups
CREATE INDEX IF NOT EXISTS idx_devices_site_id ON devices(site_id);
CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
CREATE INDEX IF NOT EXISTS idx_devices_site_status ON devices(site_id, status);
CREATE INDEX IF NOT EXISTS idx_devices_primary_ip ON devices(primary_ip) WHERE primary_ip IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_devices_librenms_id ON devices(librenms_device_id) WHERE librenms_device_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_devices_updated_at ON devices;
CREATE TRIGGER trg_devices_updated_at
    BEFORE UPDATE ON devices
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. ip_addresses
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ip_addresses (
    id              BIGSERIAL PRIMARY KEY,
    subnet_id       BIGINT       NOT NULL,
    device_id       BIGINT       NULL,
    ip_address      INET         NOT NULL,
    status          VARCHAR(20)  NOT NULL DEFAULT 'used',
    label           VARCHAR(255) NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_ip_addresses_subnet
        FOREIGN KEY (subnet_id) REFERENCES subnets(id) ON DELETE CASCADE,
    CONSTRAINT fk_ip_addresses_device
        FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    -- PRD 02 Section 3: Strict IP conflict prevention at database level
    CONSTRAINT uq_ip_addresses_ip UNIQUE (ip_address),
    CONSTRAINT ck_ip_addresses_host_mask CHECK (masklen(ip_address) = 32),
    CONSTRAINT ck_ip_addresses_status
        CHECK (status IN ('available', 'used', 'reserved', 'dhcp'))
);

CREATE INDEX IF NOT EXISTS idx_ip_addresses_subnet_id ON ip_addresses(subnet_id);
CREATE INDEX IF NOT EXISTS idx_ip_addresses_device_id ON ip_addresses(device_id) WHERE device_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ip_addresses_subnet_status ON ip_addresses(subnet_id, status);

-- Validate that allocated IP strictly belongs to its parent subnet CIDR
-- and is a usable host address (not network or broadcast for prefix <= 30)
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

DROP TRIGGER IF EXISTS trg_ip_addresses_updated_at ON ip_addresses;
CREATE TRIGGER trg_ip_addresses_updated_at
    BEFORE UPDATE ON ip_addresses
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. credentials (AES-256 encrypted at application layer via Laravel Crypt)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credentials (
    id                  BIGSERIAL PRIMARY KEY,
    device_id           BIGINT       NOT NULL,
    access_type         VARCHAR(30)  NOT NULL,
    port                INT          NULL,
    username            VARCHAR(255) NOT NULL,
    password_encrypted  TEXT         NOT NULL,
    notes               TEXT         NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_credentials_device
        FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    CONSTRAINT ck_credentials_access_type
        CHECK (access_type IN ('SSH', 'Winbox', 'WebGUI', 'IPMI', 'SMB/NAS', 'SNMP')),
    CONSTRAINT ck_credentials_port_range
        CHECK (port IS NULL OR (port BETWEEN 1 AND 65535))
);

CREATE INDEX IF NOT EXISTS idx_credentials_device_id ON credentials(device_id);

DROP TRIGGER IF EXISTS trg_credentials_updated_at ON credentials;
CREATE TRIGGER trg_credentials_updated_at
    BEFORE UPDATE ON credentials
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. topologies (React Flow JSONB canvas storage)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS topologies (
    id              BIGSERIAL PRIMARY KEY,
    site_id         BIGINT       NULL,
    name            VARCHAR(255) NOT NULL,
    description     TEXT         NULL,
    nodes_json      JSONB        NOT NULL DEFAULT '[]'::jsonb,
    edges_json      JSONB        NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_topologies_site
        FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
    CONSTRAINT ck_topologies_nodes_array CHECK (jsonb_typeof(nodes_json) = 'array'),
    CONSTRAINT ck_topologies_edges_array CHECK (jsonb_typeof(edges_json) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_topologies_site_id ON topologies(site_id);
CREATE INDEX IF NOT EXISTS idx_topologies_nodes_gin ON topologies USING gin (nodes_json);
CREATE INDEX IF NOT EXISTS idx_topologies_edges_gin ON topologies USING gin (edges_json);

DROP TRIGGER IF EXISTS trg_topologies_updated_at ON topologies;
CREATE TRIGGER trg_topologies_updated_at
    BEFORE UPDATE ON topologies
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. audit_logs (Immutable sensitive activity trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT       NULL,
    action          VARCHAR(60)  NOT NULL,
    target_type     VARCHAR(60)  NOT NULL,
    target_id       BIGINT       NULL,
    target_name     VARCHAR(255) NULL,
    ip_address      INET         NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_audit_logs_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- -----------------------------------------------------------------------------
-- 9. device_telemetry_snapshots (LibreNMS Mirror & Minimalist Graph Time-Series)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_telemetry_snapshots (
    id                BIGSERIAL PRIMARY KEY,
    device_id         BIGINT        NOT NULL,
    os                VARCHAR(100)  NULL,
    snmp_status       VARCHAR(20)   NOT NULL DEFAULT 'ok',
    ping_ms           NUMERIC(8,2)  NULL,
    cpu_percent       SMALLINT      NOT NULL DEFAULT 0,
    mem_percent       SMALLINT      NOT NULL DEFAULT 0,
    ports_up          INT           NOT NULL DEFAULT 0,
    ports_total       INT           NOT NULL DEFAULT 0,
    traffic_in_mbps   NUMERIC(10,2) NOT NULL DEFAULT 0,
    traffic_out_mbps  NUMERIC(10,2) NOT NULL DEFAULT 0,
    polled_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_telemetry_device
        FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    CONSTRAINT ck_telemetry_snmp_status CHECK (snmp_status IN ('ok', 'timeout', 'unmapped')),
    CONSTRAINT ck_telemetry_cpu_range CHECK (cpu_percent BETWEEN 0 AND 100),
    CONSTRAINT ck_telemetry_mem_range CHECK (mem_percent BETWEEN 0 AND 100),
    CONSTRAINT ck_telemetry_ports_valid CHECK (ports_up >= 0 AND ports_total >= 0 AND ports_up <= ports_total),
    CONSTRAINT ck_telemetry_traffic_nonneg CHECK (traffic_in_mbps >= 0 AND traffic_out_mbps >= 0)
);

CREATE INDEX IF NOT EXISTS idx_telemetry_device_polled
    ON device_telemetry_snapshots(device_id, polled_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_polled_at
    ON device_telemetry_snapshots(polled_at DESC);

-- -----------------------------------------------------------------------------
-- 10. librenms_alerts (Mirrored Active & Historical Alerts)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS librenms_alerts (
    id                 BIGSERIAL PRIMARY KEY,
    device_id          BIGINT       NOT NULL,
    external_alert_id  INT          NULL,
    severity           VARCHAR(20)  NOT NULL,
    rule               VARCHAR(255) NOT NULL,
    message            TEXT         NOT NULL,
    acknowledged       BOOLEAN      NOT NULL DEFAULT FALSE,
    acknowledged_by    BIGINT       NULL,
    triggered_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    resolved_at        TIMESTAMPTZ  NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_librenms_alerts_device
        FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    CONSTRAINT fk_librenms_alerts_ack_user
        FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT uq_librenms_alerts_ext_id UNIQUE (external_alert_id),
    CONSTRAINT ck_librenms_alerts_severity CHECK (severity IN ('critical', 'warning'))
);

CREATE INDEX IF NOT EXISTS idx_librenms_alerts_device_active
    ON librenms_alerts(device_id, triggered_at DESC) WHERE resolved_at IS NULL;

DROP TRIGGER IF EXISTS trg_librenms_alerts_updated_at ON librenms_alerts;
CREATE TRIGGER trg_librenms_alerts_updated_at
    BEFORE UPDATE ON librenms_alerts
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- -----------------------------------------------------------------------------
-- 10b. poller_settings (Encrypted Monitoring Poller Config)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS poller_settings (
    id                      BIGSERIAL PRIMARY KEY,
    base_url                VARCHAR(255) NOT NULL,
    api_token_encrypted     TEXT         NULL,
    sync_interval_minutes   SMALLINT     NOT NULL DEFAULT 2,
    verify_ssl              BOOLEAN      NOT NULL DEFAULT TRUE,
    last_sync_at            TIMESTAMPTZ  NULL,
    last_sync_ok            BOOLEAN      NULL,
    last_sync_message       TEXT         NULL,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 11. Operational Read Views (Dashboard, IPAM & Monitoring)
-- -----------------------------------------------------------------------------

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

COMMIT;
