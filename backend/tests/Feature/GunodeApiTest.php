<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Credential;
use App\Models\Device;
use App\Models\DeviceInterface;
use App\Models\DeviceInterfaceSnapshot;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\Site;
use App\Models\Subnet;
use App\Models\Topology;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class GunodeApiTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private User $operator;

    private User $viewer;

    private Site $siteA;

    private Subnet $subnetA;

    private Device $routerA;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::create([
            'name' => 'Admin Gunode',
            'username' => 'admin',
            'email' => 'admin@gunode.test',
            'password' => Hash::make('secret123'),
            'role' => 'admin',
        ]);

        $this->operator = User::create([
            'name' => 'Operator Gunode',
            'username' => 'operator',
            'email' => 'operator@gunode.test',
            'password' => Hash::make('secret123'),
            'role' => 'operator',
        ]);

        $this->viewer = User::create([
            'name' => 'Viewer Gunode',
            'username' => 'viewer',
            'email' => 'viewer@gunode.test',
            'password' => Hash::make('secret123'),
            'role' => 'viewer',
        ]);

        $this->siteA = Site::create([
            'name' => 'Site A (HQ)',
            'code' => 'SITE-A',
            'address' => 'Jakarta Pusat',
            'uplink_status' => 'online',
            'uplink_label' => 'Metro-E 1Gbps',
            'latency_ms' => 3.2,
        ]);

        $this->subnetA = Subnet::create([
            'site_id' => $this->siteA->id,
            'name' => 'VLAN 10 Management',
            'vlan_id' => 10,
            'cidr' => '10.10.10.0/24',
            'gateway' => '10.10.10.1',
        ]);

        $this->routerA = Device::create([
            'site_id' => $this->siteA->id,
            'name' => 'Core-Router-SiteA',
            'type' => 'router',
            'vendor' => 'MikroTik',
            'primary_ip' => '10.10.10.2',
            'librenms_device_id' => 102,
            'status' => 'up',
        ]);
    }

    public function test_auth_login_me_and_logout_flow(): void
    {
        $login = $this->postJson('/api/login', [
            'username' => 'admin',
            'password' => 'secret123',
        ]);

        $login->assertOk()
            ->assertJsonStructure(['token', 'token_type', 'user' => ['id', 'name', 'username', 'email', 'role']])
            ->assertJsonPath('user.username', 'admin');

        $token = $login->json('token');

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('username', 'admin')
            ->assertJsonPath('role', 'admin');

        $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/logout')
            ->assertOk();
    }

    public function test_user_management_rbac_admin_full_operator_create_only_viewer_blocked(): void
    {
        // Viewer has NO access to view or mutate users
        Sanctum::actingAs($this->viewer);
        $this->getJson('/api/users')->assertForbidden();
        $this->postJson('/api/users', [
            'name' => 'Blocked User',
            'username' => 'blocked_user',
            'password' => 'secret123',
            'role' => 'viewer',
        ])->assertForbidden();
        $this->putJson("/api/users/{$this->operator->id}", ['name' => 'Hack'])->assertForbidden();
        $this->deleteJson("/api/users/{$this->operator->id}")->assertForbidden();

        // Operator can view & create (non-admin), CANNOT edit or delete
        Sanctum::actingAs($this->operator);
        $this->getJson('/api/users')->assertOk();
        $createdByOp = $this->postJson('/api/users', [
            'name' => 'NOC Staff',
            'username' => 'noc_staff',
            'password' => 'secret123',
            'role' => 'viewer',
        ]);
        $createdByOp->assertCreated()->assertJsonPath('data.username', 'noc_staff');
        $newUserId = $createdByOp->json('data.id');

        // Operator cannot elevate privilege to create admin
        $this->postJson('/api/users', [
            'name' => 'Fake Admin',
            'username' => 'fake_admin',
            'password' => 'secret123',
            'role' => 'admin',
        ])->assertStatus(422);

        // Operator CANNOT edit or delete users
        $this->putJson("/api/users/{$newUserId}", ['name' => 'Edited By Op'])->assertForbidden();
        $this->deleteJson("/api/users/{$newUserId}")->assertForbidden();

        // Admin has FULL CRUD (and cannot delete self)
        Sanctum::actingAs($this->admin);
        $this->putJson("/api/users/{$newUserId}", [
            'name' => 'NOC Senior',
            'role' => 'operator',
        ])->assertOk()->assertJsonPath('data.name', 'NOC Senior')->assertJsonPath('data.role', 'operator');

        $this->deleteJson("/api/users/{$this->admin->id}")->assertStatus(422);
        $this->deleteJson("/api/users/{$newUserId}")->assertOk();
    }

    public function test_ipam_grid_and_conflict_prevention(): void
    {
        Sanctum::actingAs($this->operator);

        // Allocate valid IP
        $this->postJson('/api/ip-addresses', [
            'subnet_id' => $this->subnetA->id,
            'device_id' => $this->routerA->id,
            'ip_address' => '10.10.10.2',
            'status' => 'used',
            'label' => 'Core Router',
        ])->assertCreated();

        // Duplicate IP must return 422 Unprocessable Entity
        $this->postJson('/api/ip-addresses', [
            'subnet_id' => $this->subnetA->id,
            'ip_address' => '10.10.10.2',
            'status' => 'used',
            'label' => 'Conflict Device',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['ip_address']);

        // IP outside parent CIDR must return 422
        $this->postJson('/api/ip-addresses', [
            'subnet_id' => $this->subnetA->id,
            'ip_address' => '10.10.99.5',
            'status' => 'used',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['ip_address']);

        // Overlapping subnet CIDR must return 422
        $this->postJson('/api/subnets', [
            'site_id' => $this->siteA->id,
            'name' => 'Overlap VLAN',
            'cidr' => '10.10.10.0/25',
            'gateway' => '10.10.10.1',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['cidr']);

        // Grid returns 254 host slots with .2 marked used
        $grid = $this->getJson("/api/subnets/{$this->subnetA->id}/grid");
        $grid->assertOk()
            ->assertJsonPath('summary.total', 254)
            ->assertJsonPath('summary.used', 1)
            ->assertJsonPath('summary.available', 253);
    }

    public function test_credentials_encryption_reveal_and_mandatory_audit_log(): void
    {
        Sanctum::actingAs($this->operator);

        $plainSecret = 'SuperSecret!MikroTik#2026';

        $create = $this->postJson('/api/credentials', [
            'device_id' => $this->routerA->id,
            'access_type' => 'Winbox',
            'port' => 8291,
            'username' => 'netops_hq',
            'password' => $plainSecret,
        ]);

        $create->assertCreated()
            ->assertJsonMissing(['password_encrypted'])
            ->assertJsonMissing(['password']);

        $credId = $create->json('data.id');
        $rawRecord = Credential::findOrFail($credId);

        // Stored DB value MUST be encrypted and never equal plaintext
        $this->assertNotSame($plainSecret, $rawRecord->password_encrypted);
        $this->assertSame($plainSecret, Crypt::decryptString($rawRecord->password_encrypted));

        // Listing device credentials NEVER exposes password
        $list = $this->getJson("/api/devices/{$this->routerA->id}/credentials");
        $list->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonMissing(['password_encrypted'])
            ->assertJsonMissing([$plainSecret]);

        // Reveal decrypts password AND adds 1 row to audit_logs
        $beforeCount = AuditLog::where('action', 'reveal_password')->count();

        $reveal = $this->postJson("/api/credentials/{$credId}/reveal");
        $reveal->assertOk()
            ->assertJsonPath('password', $plainSecret)
            ->assertJsonPath('audited', true);

        $this->assertSame(
            $beforeCount + 1,
            AuditLog::where('action', 'reveal_password')
                ->where('target_id', $credId)
                ->where('user_id', $this->operator->id)
                ->count()
        );
    }

    public function test_rbac_restricts_viewer_and_operator_correctly(): void
    {
        $cred = Credential::create([
            'device_id' => $this->routerA->id,
            'access_type' => 'SSH',
            'port' => 22,
            'username' => 'admin',
            'password_encrypted' => Crypt::encryptString('SecretPass99!'),
        ]);

        // Viewer CANNOT reveal password -> 403
        Sanctum::actingAs($this->viewer);
        $this->postJson("/api/credentials/{$cred->id}/reveal")->assertForbidden();
        $this->deleteJson("/api/devices/{$this->routerA->id}")->assertForbidden();
        $this->getJson('/api/audit-logs')->assertForbidden();
        // Viewer CAN read dashboard & devices
        $this->getJson('/api/dashboard/summary')->assertOk();
        $this->getJson('/api/devices')->assertOk();

        // Operator CAN reveal password, CANNOT delete device or read audit logs
        Sanctum::actingAs($this->operator);
        $this->postJson("/api/credentials/{$cred->id}/reveal")->assertOk();
        $this->deleteJson("/api/devices/{$this->routerA->id}")->assertForbidden();
        $this->getJson('/api/audit-logs')->assertForbidden();

        // Admin CAN read audit logs and delete device
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/audit-logs')->assertOk();
        $this->deleteJson("/api/devices/{$this->routerA->id}")->assertOk();
    }

    public function test_topology_returns_live_device_statuses(): void
    {
        Sanctum::actingAs($this->operator);

        $topo = Topology::create([
            'site_id' => $this->siteA->id,
            'name' => 'Site A Core',
            'nodes_json' => [
                ['id' => 'n1', 'device_id' => $this->routerA->id, 'position' => ['x' => 100, 'y' => 100]],
            ],
            'edges_json' => [],
        ]);

        $this->getJson("/api/topologies/{$topo->id}")
            ->assertOk()
            ->assertJsonPath("data.devices.{$this->routerA->id}.status", 'up');

        // Save multiple cables with exact sourceHandle & targetHandle and verify round-trip persistence
        $this->putJson("/api/topologies/{$topo->id}", [
            'nodes_json' => [
                ['id' => 'n1', 'device_id' => $this->routerA->id, 'position' => ['x' => 120, 'y' => 85]],
                ['id' => 'n2', 'device_id' => $this->routerA->id, 'position' => ['x' => 420, 'y' => 210]],
            ],
            'edges_json' => [
                [
                    'id' => 'e1',
                    'source' => 'n1',
                    'target' => 'n2',
                    'sourceHandle' => 'right-1',
                    'targetHandle' => 'top-2',
                    'sourceInterface' => 'ether1',
                    'targetInterface' => 'sfp1',
                    'waypoints' => [
                        ['x' => 280, 'y' => 85],
                        ['x' => 280, 'y' => 150],
                        ['x' => 420, 'y' => 150],
                    ],
                    'label' => 'ether1 → sfp1',
                    'linkType' => 'fiber',
                ],
                [
                    'id' => 'e2',
                    'source' => 'n1',
                    'target' => 'n2',
                    'sourceHandle' => 'right-2',
                    'targetHandle' => 'left-1',
                    'sourceInterface' => 'ether2',
                    'targetInterface' => 'Gi0/1',
                    'label' => 'ether2 → Gi0/1',
                    'linkType' => 'copper',
                ],
            ],
        ])->assertOk()
            ->assertJsonCount(2, 'data.edges_json')
            ->assertJsonPath('data.edges_json.0.sourceHandle', 'right-1')
            ->assertJsonPath('data.edges_json.0.targetHandle', 'top-2')
            ->assertJsonPath('data.edges_json.0.sourceInterface', 'ether1')
            ->assertJsonPath('data.edges_json.0.targetInterface', 'sfp1')
            ->assertJsonPath('data.edges_json.0.waypoints.1.x', 280)
            ->assertJsonPath('data.edges_json.0.waypoints.1.y', 150)
            ->assertJsonPath('data.edges_json.1.sourceHandle', 'right-2')
            ->assertJsonPath('data.edges_json.1.targetHandle', 'left-1')
            ->assertJsonPath('data.edges_json.1.sourceInterface', 'ether2')
            ->assertJsonPath('data.edges_json.1.targetInterface', 'Gi0/1');
    }

    public function test_native_poller_polls_device_records_snapshot_and_metrics(): void
    {
        Sanctum::actingAs($this->admin);

        // Configure routerA to loopback ICMP for deterministic fast local poll
        $this->routerA->update([
            'primary_ip' => '127.0.0.1',
            'monitor_mode' => 'icmp',
            'status' => 'down',
        ]);

        $this->postJson('/api/monitoring/poll')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('polled', 1);

        $this->assertSame(1, DeviceTelemetrySnapshot::where('device_id', $this->routerA->id)->count());

        // Single-device probe & historical metrics endpoints
        $this->postJson("/api/devices/{$this->routerA->id}/poll")
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('device_id', $this->routerA->id);

        $this->getJson('/api/monitoring/metrics?range=1H')
            ->assertOk()
            ->assertJsonPath('range', '1H')
            ->assertJsonStructure(['snapshots']);

        $this->getJson("/api/monitoring/devices/{$this->routerA->id}/metrics?range=6H")
            ->assertOk()
            ->assertJsonCount(2, 'snapshots');

        // Artisan command works cleanly
        $this->artisan('gunode:poll')->assertExitCode(0);
    }

    public function test_device_native_monitor_mode_and_encrypted_snmp_community(): void
    {
        Sanctum::actingAs($this->admin);

        $res = $this->postJson('/api/devices', [
            'site_id' => $this->siteA->id,
            'name' => 'Arista-Core',
            'type' => 'switch',
            'primary_ip' => '10.43.11.3',
            'monitor_mode' => 'icmp_snmp',
            'snmp_community' => 'secret_ro_comm',
            'snmp_port' => 161,
        ])->assertCreated()
            ->assertJsonPath('data.monitor_mode', 'icmp_snmp')
            ->assertJsonPath('data.has_custom_snmp_community', true)
            ->assertJsonMissing(['snmp_community_encrypted']);

        $devId = $res->json('data.id');
        $dev = Device::findOrFail($devId);
        $this->assertSame('secret_ro_comm', $dev->decryptedSnmpCommunity());

        // Revert to global default community
        $this->putJson("/api/devices/{$devId}", [
            'clear_snmp_community' => true,
        ])->assertOk()
            ->assertJsonPath('data.has_custom_snmp_community', false);
    }

    public function test_site_provider_bandwidth_gateway_and_public_ip_crud(): void
    {
        Sanctum::actingAs($this->admin);

        // Create site with provider, bandwidth, gateway, and public IP (CIDR 0.0.0.0/0 format)
        $res = $this->postJson('/api/sites', [
            'name' => 'Surabaya Branch',
            'code' => 'SBY-01',
            'address' => 'Jl. Basuki Rahmat, Surabaya',
            'network_provider' => 'Telkom Astinet',
            'bandwidth_mbps' => 200,
            'bandwidth_type' => 'Dedicated',
            'gateway_ip' => '103.10.20.1',
            'gateway_status' => 'online',
            'public_ip' => '103.10.20.2/29',
            'latency_ms' => 4.2,
        ])->assertCreated()
            ->assertJsonPath('data.network_provider', 'Telkom Astinet')
            ->assertJsonPath('data.bandwidth_type', 'Dedicated')
            ->assertJsonPath('data.gateway_ip', '103.10.20.1')
            ->assertJsonPath('data.gateway_status', 'online')
            ->assertJsonPath('data.public_ip', '103.10.20.2/29');

        $siteId = $res->json('data.id');
        $this->assertEquals(200.0, (float) $res->json('data.bandwidth_mbps'));

        // Update bandwidth type to Local Loop and Public IP to 0.0.0.0/0
        $this->putJson("/api/sites/{$siteId}", [
            'bandwidth_mbps' => 500,
            'bandwidth_type' => 'Local Loop',
            'gateway_status' => 'timeout',
            'public_ip' => '0.0.0.0/0',
        ])->assertOk()
            ->assertJsonPath('data.bandwidth_type', 'Local Loop')
            ->assertJsonPath('data.gateway_status', 'timeout')
            ->assertJsonPath('data.uplink_status', 'offline')
            ->assertJsonPath('data.public_ip', '0.0.0.0/0');

        // Reject invalid bandwidth_type, invalid IPv4 gateway, and public IP missing /prefix
        $this->postJson('/api/sites', [
            'name' => 'Bad Site',
            'code' => 'BAD-01',
            'bandwidth_type' => 'Satellite',
            'gateway_ip' => '999.999.1.1',
            'public_ip' => '103.10.20.2',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['bandwidth_type', 'gateway_ip', 'public_ip']);

        // Reject public IP with prefix > 32
        $this->postJson('/api/sites', [
            'name' => 'Bad Prefix Site',
            'code' => 'BAD-02',
            'public_ip' => '103.10.20.2/33',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['public_ip']);
    }

    public function test_site_gateway_ping_endpoint_validates_and_returns_icmp_payload(): void
    {
        // Viewer cannot run ping check -> 403
        Sanctum::actingAs($this->viewer);
        $this->postJson('/api/sites/ping', [
            'gateway_ip' => '127.0.0.1',
        ])->assertForbidden();

        // Operator validation error on invalid IP -> 422
        Sanctum::actingAs($this->operator);
        $this->postJson('/api/sites/ping', [
            'gateway_ip' => 'not-an-ip',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['gateway_ip']);

        // Valid ICMP ping request updates site record and returns protocol/status
        $pingRes = $this->postJson('/api/sites/ping', [
            'gateway_ip' => '127.0.0.1',
            'site_id' => $this->siteA->id,
        ])->assertOk()
            ->assertJsonPath('gateway_ip', '127.0.0.1')
            ->assertJsonPath('protocol', 'ICMP');

        $status = $pingRes->json('status');
        $this->assertContains($status, ['online', 'timeout']);
        $this->assertSame('127.0.0.1', $this->siteA->fresh()->gateway_ip);
        $this->assertSame($status, $this->siteA->fresh()->gateway_status);
    }

    public function test_native_monitoring_settings_and_whatsapp_alert_test(): void
    {
        // Operator cannot update monitoring settings -> 403
        Sanctum::actingAs($this->operator);
        $this->putJson('/api/monitoring/settings', [
            'sync_interval_minutes' => 1,
        ])->assertForbidden();

        // Admin saves encrypted SNMPv2c community, SMTP password, and WhatsApp Fonnte config
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/monitoring/settings', [
            'sync_interval_minutes' => 1,
            'default_snmp_community' => 'wm_snmp_ro',
            'down_threshold_count' => 2,
            'latency_warn_ms' => 120,
            'cpu_warn_percent' => 85,
            'notify_email_enabled' => true,
            'smtp_host' => 'smtp.gmail.com',
            'smtp_port' => 587,
            'smtp_encryption' => 'tls',
            'smtp_username' => 'noc@gunode.local',
            'smtp_password' => 'app_pass_secret',
            'alert_email_recipients' => 'ops@gunode.local',
            'notify_whatsapp_enabled' => true,
            'whatsapp_provider' => 'fonnte',
            'whatsapp_api_url' => 'https://api.fonnte.com/send',
            'whatsapp_api_token' => 'fonnte_tok_9876',
            'whatsapp_targets' => '6281234567890',
            'notify_on_recovery' => true,
        ])->assertOk()
            ->assertJsonPath('data.engine', 'native')
            ->assertJsonPath('data.sync_interval_minutes', 1)
            ->assertJsonPath('data.default_snmp_community_configured', true)
            ->assertJsonPath('data.smtp_password_configured', true)
            ->assertJsonPath('data.whatsapp_token_configured', true)
            ->assertJsonPath('data.whatsapp_provider', 'fonnte');

        Http::fake([
            'https://api.fonnte.com/send' => Http::response(['status' => true], 200),
        ]);

        $this->postJson('/api/monitoring/test-whatsapp')
            ->assertOk()
            ->assertJsonPath('ok', true);

        Http::assertSent(fn ($req) => $req->url() === 'https://api.fonnte.com/send'
            && $req->hasHeader('Authorization', 'fonnte_tok_9876'));
    }

    public function test_security_unauthenticated_block_logout_revocation_rate_limit_and_self_demotion(): void
    {
        // Unauthenticated requests MUST receive 401
        $this->getJson('/api/me')->assertUnauthorized();
        $this->getJson('/api/devices')->assertUnauthorized();
        $this->getJson('/api/credentials')->assertUnauthorized();
        $this->getJson('/api/users')->assertUnauthorized();
        $this->getJson('/api/audit-logs')->assertUnauthorized();
        $this->postJson('/api/monitoring/poll')->assertUnauthorized();

        // Wrong password & SQLi payload rejected with 422
        $this->postJson('/api/login', [
            'username' => 'admin',
            'password' => 'wrong-pass',
        ])->assertStatus(422);

        $this->postJson('/api/login', [
            'username' => "admin' OR '1'='1",
            'password' => 'secret123',
        ])->assertStatus(422);

        // Login -> Logout -> Reusing revoked token MUST fail with 401
        $login = $this->postJson('/api/login', [
            'username' => 'admin',
            'password' => 'secret123',
        ])->assertOk();
        $token = $login->json('token');

        $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/logout')
            ->assertOk();

        // Clear Sanctum in-memory guard cache before verifying revoked token
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/me')
            ->assertUnauthorized();

        // Brute-force login rate limiter triggers 429 after 10 attempts/min (already made 3 login calls above)
        for ($i = 0; $i < 7; $i++) {
            $this->postJson('/api/login', [
                'username' => 'admin',
                'password' => 'bad',
            ])->assertStatus(422);
        }
        $this->postJson('/api/login', [
            'username' => 'admin',
            'password' => 'bad',
        ])->assertStatus(429);

        // Admin cannot demote their own active role
        Sanctum::actingAs($this->admin);
        $this->putJson("/api/users/{$this->admin->id}", [
            'role' => 'viewer',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['role']);
    }

    public function test_site_multi_provider_crud_and_backup_provider_ping(): void
    {
        Sanctum::actingAs($this->admin);

        $res = $this->postJson('/api/sites', [
            'name' => 'Jakarta DC',
            'code' => 'JKT-DC',
            'providers' => [
                [
                    'name' => 'Moratelindo',
                    'bandwidth_mbps' => 500,
                    'bandwidth_type' => 'Dedicated',
                    'gateway_ip' => '119.235.208.161',
                    'gateway_status' => 'online',
                    'latency_ms' => 2.1,
                    'public_ip' => '119.235.208.160/29',
                ],
                [
                    'name' => 'iForte Backup',
                    'bandwidth_mbps' => 200,
                    'bandwidth_type' => 'Broadband',
                    'gateway_ip' => '103.55.10.1',
                    'gateway_status' => 'timeout',
                    'public_ip' => '103.55.10.2/30',
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('data.network_provider', 'Moratelindo')
            ->assertJsonPath('data.uplink_status', 'degraded')
            ->assertJsonCount(2, 'data.providers_json')
            ->assertJsonPath('data.providers_json.1.name', 'iForte Backup');

        $siteId = $res->json('data.id');

        // Ping backup provider (index 1) with loopback IP updates provider[1] without overwriting primary gateway
        $this->postJson('/api/sites/ping', [
            'gateway_ip' => '127.0.0.1',
            'site_id' => $siteId,
            'provider_index' => 1,
        ])->assertOk()
            ->assertJsonPath('protocol', 'ICMP');

        $fresh = Site::findOrFail($siteId);
        $this->assertSame('119.235.208.161', $fresh->gateway_ip);
        $this->assertSame('127.0.0.1', $fresh->providers_json[1]['gateway_ip']);
    }

    public function test_per_interface_snmp_endpoints_short_timelines_and_live_ping(): void
    {
        Sanctum::actingAs($this->admin);

        $this->routerA->update([
            'primary_ip' => '127.0.0.1',
            'monitor_mode' => 'icmp_snmp',
        ]);

        DeviceInterface::create([
            'device_id' => $this->routerA->id,
            'if_index' => 7,
            'name' => 'Eth2 - MORATEL',
            'alias' => 'INET - MORATEL',
            'admin_status' => 'up',
            'oper_status' => 'up',
            'speed_mbps' => 1000,
            'in_mbps' => 12.5,
            'out_mbps' => 4.2,
            'polled_at' => now(),
        ]);

        DeviceInterfaceSnapshot::create([
            'device_id' => $this->routerA->id,
            'if_index' => 7,
            'oper_status' => 'up',
            'in_mbps' => 12.5,
            'out_mbps' => 4.2,
            'polled_at' => now()->subMinutes(2),
        ]);

        $this->getJson("/api/monitoring/devices/{$this->routerA->id}/interfaces")
            ->assertOk()
            ->assertJsonCount(1, 'interfaces')
            ->assertJsonPath('interfaces.0.name', 'Eth2 - MORATEL');

        foreach (['5M', '15M', '30M'] as $range) {
            $this->getJson("/api/monitoring/devices/{$this->routerA->id}/interfaces/7/metrics?range={$range}")
                ->assertOk()
                ->assertJsonPath('range', $range)
                ->assertJsonCount(1, 'snapshots');
        }

        $this->getJson("/api/monitoring/devices/{$this->routerA->id}/live-ping")
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('device_id', $this->routerA->id);
    }

    public function test_security_denies_file_uploads_scripts_xss_and_unsafe_urls(): void
    {
        Sanctum::actingAs($this->admin);

        // 1. File uploads MUST be denied with 415 Unsupported Media Type
        $fakePhp = UploadedFile::fake()->create('shell.php', 4, 'application/x-php');
        $this->post('/api/devices', [
            'site_id' => $this->siteA->id,
            'name' => 'Upload Test',
            'type' => 'server',
            'file' => $fakePhp,
        ], ['Accept' => 'application/json'])->assertStatus(415);

        // 2. Script / HTML / XSS inputs MUST be denied with 422
        $this->postJson('/api/sites', [
            'name' => '<script>alert(1)</script>',
            'code' => 'XSS-01',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['name']);

        $this->postJson('/api/devices', [
            'site_id' => $this->siteA->id,
            'name' => 'Router Test',
            'type' => 'router',
            'notes' => '<img src=x onerror=alert(document.cookie)>',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['notes']);

        $this->postJson('/api/devices', [
            'site_id' => $this->siteA->id,
            'name' => 'javascript:alert(1)',
            'type' => 'router',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['name']);

        // 3. URL inputs in non-URL text fields MUST be denied with 422
        $this->postJson('/api/sites', [
            'name' => 'Site Normal',
            'code' => 'URL-01',
            'address' => 'https://evil.example.com/phish',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['address']);

        $this->postJson('/api/devices', [
            'site_id' => $this->siteA->id,
            'name' => 'Device URL Test',
            'type' => 'server',
            'notes' => 'Visit www.malicious-site.com',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['notes']);

        // 4. Dangerous schemes & SSRF loopback/metadata on whitelisted whatsapp_api_url MUST be denied
        $this->putJson('/api/monitoring/settings', [
            'whatsapp_api_url' => 'file:///etc/passwd',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['whatsapp_api_url']);

        $this->putJson('/api/monitoring/settings', [
            'whatsapp_api_url' => 'http://127.0.0.1:5432/',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['whatsapp_api_url']);

        $this->putJson('/api/monitoring/settings', [
            'whatsapp_api_url' => 'http://169.254.169.254/latest/meta-data/',
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['whatsapp_api_url']);

        // 5. Legitimate external HTTPS WhatsApp API URL + OWASP headers still pass
        $this->putJson('/api/monitoring/settings', [
            'whatsapp_api_url' => 'https://api.fonnte.com/send',
        ])->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY');
    }
}
