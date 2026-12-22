<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Credential;
use App\Models\Device;
use App\Models\DeviceTelemetrySnapshot;
use App\Models\Site;
use App\Models\Subnet;
use App\Models\Topology;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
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

    public function test_librenms_sync_marks_device_down_and_records_telemetry(): void
    {
        Sanctum::actingAs($this->admin);

        Http::fake([
            '*/devices' => Http::response([
                'status' => 'ok',
                'devices' => [
                    [
                        'device_id' => 102,
                        'status' => 0,
                        'os' => 'routeros',
                        'uptime' => 0,
                        'last_ping_timetaken' => null,
                    ],
                ],
            ], 200),
        ]);

        $this->postJson('/api/librenms/sync')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('synced', 1)
            ->assertJsonPath('down', 1);

        $this->assertSame('down', $this->routerA->fresh()->status);
        $this->assertSame(1, DeviceTelemetrySnapshot::where('device_id', $this->routerA->id)->count());
    }

    public function test_librenms_artisan_command_marks_device_up(): void
    {
        $this->routerA->update(['status' => 'down']);

        Http::fake([
            '*/devices' => Http::response([
                'status' => 'ok',
                'devices' => [
                    [
                        'device_id' => 102,
                        'status' => 1,
                        'os' => 'routeros',
                        'uptime' => 90061,
                        'last_ping_timetaken' => 1.4,
                        'cpu_percent' => 28,
                        'mem_percent' => 44,
                    ],
                ],
            ], 200),
        ]);

        $this->artisan('librenms:sync')->assertExitCode(0);
        $this->assertSame('up', $this->routerA->fresh()->status);
        $this->assertSame('1d 01h 01m', $this->routerA->fresh()->uptime_text);
    }

    public function test_librenms_sync_handles_timeout_gracefully(): void
    {
        Sanctum::actingAs($this->admin);

        Http::fake(function () {
            throw new ConnectionException('Connection timed out');
        });

        $this->postJson('/api/librenms/sync')
            ->assertStatus(502)
            ->assertJsonPath('ok', false);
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

    public function test_poller_settings_persist_encrypted_and_normalize_api_url(): void
    {
        // Operator cannot update poller settings -> 403
        Sanctum::actingAs($this->operator);
        $this->putJson('/api/monitoring/settings', [
            'base_url' => 'http://10.43.11.85:8732',
            'api_token' => 'secret_token_9999',
        ])->assertForbidden();

        // Admin saves settings without /api/v0 suffix -> auto-normalized & token masked
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/monitoring/settings', [
            'base_url' => 'http://10.43.11.85:8732',
            'api_token' => 'secret_token_9999',
            'sync_interval_minutes' => 1,
            'verify_ssl' => false,
        ])->assertOk()
            ->assertJsonPath('data.base_url', 'http://10.43.11.85:8732')
            ->assertJsonPath('data.api_base_url', 'http://10.43.11.85:8732/api/v0')
            ->assertJsonPath('data.configured', true)
            ->assertJsonPath('data.api_token_masked', '••••••••••••9999')
            ->assertJsonPath('data.sync_interval_minutes', 1)
            ->assertJsonPath('data.verify_ssl', false);

        // Test connection hits normalized /api/v0/devices with X-Auth-Token header
        Http::fake([
            'http://10.43.11.85:8732/api/v0/devices' => Http::response([
                'status' => 'ok',
                'devices' => [
                    ['device_id' => 55, 'ip' => '10.10.10.1', 'status' => 1],
                ],
            ], 200),
        ]);

        $this->postJson('/api/monitoring/test')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('remote_devices', 1)
            ->assertJsonPath('api_base_url', 'http://10.43.11.85:8732/api/v0');

        Http::assertSent(fn ($req) => $req->url() === 'http://10.43.11.85:8732/api/v0/devices'
            && $req->hasHeader('X-Auth-Token', 'secret_token_9999'));
    }

    public function test_poller_remote_devices_discovery_and_import(): void
    {
        Sanctum::actingAs($this->admin);

        $this->putJson('/api/monitoring/settings', [
            'base_url' => 'http://10.43.11.85:8732',
            'api_token' => 'secret_token_import',
        ])->assertOk();

        Http::fake([
            'http://10.43.11.85:8732/api/v0/devices' => Http::response([
                'status' => 'ok',
                'devices' => [
                    [
                        'device_id' => 102,
                        'hostname' => '10.10.10.1',
                        'sysName' => 'Core-Router-A',
                        'ip' => '10.10.10.1',
                        'os' => 'routeros',
                        'hardware' => 'CCR2004',
                        'type' => 'network',
                        'status' => 1,
                    ],
                    [
                        'device_id' => 205,
                        'hostname' => '10.10.10.25',
                        'sysName' => 'Dist-Switch-25',
                        'ip' => '10.10.10.25',
                        'os' => 'procurve',
                        'hardware' => 'Aruba 2930F',
                        'type' => 'network',
                        'status' => 1,
                    ],
                ],
            ], 200),
            'http://10.43.11.85:8732/api/v0/*' => Http::response(['status' => 'ok'], 200),
        ]);

        // Discovery shows 1 already linked (102) and 1 new (205)
        $this->getJson('/api/monitoring/remote-devices')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonCount(2, 'devices')
            ->assertJsonPath('devices.0.already_linked', true)
            ->assertJsonPath('devices.1.already_linked', false)
            ->assertJsonPath('devices.1.type', 'switch')
            ->assertJsonPath('devices.1.vendor', 'HPE Aruba');

        // Import device #205 into Site A
        $this->postJson('/api/monitoring/import', [
            'site_id' => $this->siteA->id,
            'remote_device_ids' => [205],
        ])->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('imported', 1);

        $imported = Device::where('librenms_device_id', 205)->first();
        $this->assertNotNull($imported);
        $this->assertSame('Dist-Switch-25', $imported->name);
        $this->assertSame('10.10.10.25', $imported->primary_ip);
        $this->assertSame('switch', $imported->type);
    }
}
