<?php

use App\Http\Controllers\Api\AdminController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CredentialController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DeviceController;
use App\Http\Controllers\Api\IpAddressController;
use App\Http\Controllers\Api\MonitoringController;
use App\Http\Controllers\Api\SiteController;
use App\Http\Controllers\Api\SubnetController;
use App\Http\Controllers\Api\TopologyController;
use Illuminate\Support\Facades\Route;

// Public Authentication Endpoint (PRD 03) — rate-limited against brute-force
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:10,1');

// Protected RESTful API (Sanctum Token / Cookie Auth)
Route::middleware('auth:sanctum')->group(function (): void {
    // Auth
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me', [AuthController::class, 'me']);

    // Read-only endpoints accessible by all authenticated roles (admin, operator, viewer)
    Route::get('/dashboard/summary', [DashboardController::class, 'summary']);

    Route::get('/sites', [SiteController::class, 'index']);
    Route::get('/sites/{site}', [SiteController::class, 'show']);

    Route::get('/topologies', [TopologyController::class, 'index']);
    Route::get('/topologies/{topology}', [TopologyController::class, 'show']);

    Route::get('/subnets', [SubnetController::class, 'index']);
    Route::get('/subnets/{subnet}/grid', [SubnetController::class, 'grid']);
    Route::get('/ip-addresses', [IpAddressController::class, 'index']);

    Route::get('/devices', [DeviceController::class, 'index']);
    Route::get('/devices/{device}', [DeviceController::class, 'show']);
    Route::get('/devices/{device}/credentials', [CredentialController::class, 'indexByDevice']);
    Route::get('/credentials', [CredentialController::class, 'index']);

    Route::get('/monitoring/overview', [MonitoringController::class, 'overview']);
    Route::get('/monitoring/settings', [MonitoringController::class, 'settings']);
    Route::get('/monitoring/metrics', [MonitoringController::class, 'aggregateMetrics']);
    Route::get('/monitoring/devices/{device}/metrics', [MonitoringController::class, 'deviceMetrics']);
    Route::get('/monitoring/devices/{device}/interfaces', [MonitoringController::class, 'deviceInterfaces']);
    Route::get('/monitoring/devices/{device}/interfaces/{ifIndex}/metrics', [MonitoringController::class, 'interfaceMetrics']);
    Route::get('/monitoring/devices/{device}/live-ping', [MonitoringController::class, 'livePing']);

    // Operator & Admin endpoints (IPAM, Topology, Devices create/update, Credentials reveal/manage, Sync)
    Route::middleware('role:admin,operator')->group(function (): void {
        Route::post('/sites', [SiteController::class, 'store']);
        Route::post('/sites/ping', [SiteController::class, 'pingGateway']);
        Route::put('/sites/{site}', [SiteController::class, 'update']);

        Route::post('/topologies', [TopologyController::class, 'store']);
        Route::put('/topologies/{topology}', [TopologyController::class, 'update']);
        Route::delete('/topologies/{topology}', [TopologyController::class, 'destroy']);

        Route::post('/subnets', [SubnetController::class, 'store']);
        Route::post('/ip-addresses', [IpAddressController::class, 'store']);
        Route::put('/ip-addresses/{ipAddress}', [IpAddressController::class, 'update']);
        Route::delete('/ip-addresses/{ipAddress}', [IpAddressController::class, 'destroy']);

        Route::post('/devices', [DeviceController::class, 'store']);
        Route::put('/devices/{device}', [DeviceController::class, 'update']);

        Route::post('/credentials', [CredentialController::class, 'store']);
        Route::post('/credentials/{credential}/reveal', [CredentialController::class, 'reveal']);
        Route::delete('/credentials/{credential}', [CredentialController::class, 'destroy']);

        Route::post('/monitoring/poll', [MonitoringController::class, 'pollAll']);
        Route::post('/devices/{device}/poll', [MonitoringController::class, 'pollDevice']);
        Route::post('/monitoring/test-email', [MonitoringController::class, 'testEmail']);
        Route::post('/monitoring/test-whatsapp', [MonitoringController::class, 'testWhatsApp']);
        Route::post('/monitoring/alerts/{alert}/acknowledge', [MonitoringController::class, 'acknowledgeAlert']);

        // User Management: Operator can view & create only; Viewer has NO access (403)
        Route::get('/users', [AdminController::class, 'users']);
        Route::post('/users', [AdminController::class, 'storeUser']);
    });

    // Admin-only endpoints (Delete sites/subnets/devices, Edit/Delete Users, Audit Logs)
    Route::middleware('role:admin')->group(function (): void {
        Route::delete('/sites/{site}', [SiteController::class, 'destroy']);
        Route::delete('/subnets/{subnet}', [SubnetController::class, 'destroy']);
        Route::delete('/devices/{device}', [DeviceController::class, 'destroy']);

        Route::put('/monitoring/settings', [MonitoringController::class, 'updateSettings']);

        Route::put('/users/{user}', [AdminController::class, 'updateUser']);
        Route::delete('/users/{user}', [AdminController::class, 'destroyUser']);
        Route::get('/audit-logs', [AdminController::class, 'auditLogs']);
    });
});
