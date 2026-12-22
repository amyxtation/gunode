-- =============================================================================
-- Gunode — PRD 02 PostgreSQL Constraint & Integrity Verification Suite
-- Safe to run repeatedly: executes inside a transaction and rolls back test writes.
-- =============================================================================

BEGIN;

DO $$
DECLARE
    v_site_a_id   BIGINT;
    v_sub_a_id    BIGINT;
    v_count       INT;
BEGIN
    -- 0. Confirm seeded baseline exists
    SELECT COUNT(*) INTO v_count FROM sites;
    IF v_count < 2 THEN
        RAISE EXCEPTION 'FAIL [Baseline]: Expected at least 2 seeded sites, got %', v_count;
    END IF;

    SELECT id INTO v_site_a_id FROM sites WHERE code = 'SITE-A';
    SELECT id INTO v_sub_a_id  FROM subnets WHERE cidr = '10.10.10.0/24'::cidr;

    -- Test 1: Duplicate IP address must be rejected (PRD 02 & PRD 04)
    BEGIN
        INSERT INTO ip_addresses (subnet_id, ip_address, status, label)
        VALUES (v_sub_a_id, '10.10.10.1'::inet, 'used', 'Duplicate IP test');
        RAISE EXCEPTION 'FAIL [Test 1]: Duplicate IP 10.10.10.1 should have been rejected!';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS [Test 1]: Duplicate IP rejected with unique_violation.';
    END;

    -- Test 2: IP outside parent subnet CIDR must be rejected by trigger
    BEGIN
        INSERT INTO ip_addresses (subnet_id, ip_address, status, label)
        VALUES (v_sub_a_id, '10.10.99.5'::inet, 'used', 'Out-of-CIDR IP test');
        RAISE EXCEPTION 'FAIL [Test 2]: Out-of-CIDR IP 10.10.99.5 should have been rejected!';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS [Test 2]: Out-of-CIDR IP rejected with check_violation.';
    END;

    -- Test 3: Network (.0) and Broadcast (.255) addresses must be rejected
    BEGIN
        INSERT INTO ip_addresses (subnet_id, ip_address, status, label)
        VALUES (v_sub_a_id, '10.10.10.0'::inet, 'reserved', 'Network addr test');
        RAISE EXCEPTION 'FAIL [Test 3a]: Network address 10.10.10.0 should have been rejected!';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS [Test 3a]: Network address rejected.';
    END;

    BEGIN
        INSERT INTO ip_addresses (subnet_id, ip_address, status, label)
        VALUES (v_sub_a_id, '10.10.10.255'::inet, 'reserved', 'Broadcast addr test');
        RAISE EXCEPTION 'FAIL [Test 3b]: Broadcast address 10.10.10.255 should have been rejected!';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS [Test 3b]: Broadcast address rejected.';
    END;

    -- Test 4: Overlapping CIDR block must be rejected via GiST inet_ops exclusion
    BEGIN
        INSERT INTO subnets (site_id, name, vlan_id, cidr, gateway)
        VALUES (v_site_a_id, 'Overlapping VLAN Test', 99, '10.10.10.0/25'::cidr, '10.10.10.1'::inet);
        RAISE EXCEPTION 'FAIL [Test 4]: Overlapping CIDR 10.10.10.0/25 should have been rejected!';
    EXCEPTION WHEN exclusion_violation THEN
        RAISE NOTICE 'PASS [Test 4]: Overlapping CIDR rejected with exclusion_violation.';
    END;

    -- Test 5: Gateway outside subnet CIDR must be rejected
    BEGIN
        INSERT INTO subnets (site_id, name, vlan_id, cidr, gateway)
        VALUES (v_site_a_id, 'Bad Gateway VLAN', 88, '10.10.88.0/24'::cidr, '10.10.99.1'::inet);
        RAISE EXCEPTION 'FAIL [Test 5]: Gateway outside CIDR should have been rejected!';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS [Test 5]: Gateway outside CIDR rejected with check_violation.';
    END;

    -- Test 6: Valid new IP inside CIDR succeeds
    INSERT INTO ip_addresses (subnet_id, ip_address, status, label)
    VALUES (v_sub_a_id, '10.10.10.250'::inet, 'reserved', 'Verification Test Slot');
    RAISE NOTICE 'PASS [Test 6]: Valid host IP 10.10.10.250 inserted cleanly.';

    -- Test 7: Operational views query cleanly
    SELECT COUNT(*) INTO v_count FROM v_site_health_summary;
    IF v_count < 2 THEN
        RAISE EXCEPTION 'FAIL [Test 7a]: v_site_health_summary returned % rows', v_count;
    END IF;
    SELECT COUNT(*) INTO v_count FROM v_subnet_utilization;
    IF v_count < 4 THEN
        RAISE EXCEPTION 'FAIL [Test 7b]: v_subnet_utilization returned % rows', v_count;
    END IF;
    SELECT COUNT(*) INTO v_count FROM v_device_latest_telemetry;
    IF v_count < 11 THEN
        RAISE EXCEPTION 'FAIL [Test 7c]: v_device_latest_telemetry returned % rows', v_count;
    END IF;
    RAISE NOTICE 'PASS [Test 7]: All operational views (site health, subnet utilization, latest telemetry) verified.';
END $$;

ROLLBACK;
