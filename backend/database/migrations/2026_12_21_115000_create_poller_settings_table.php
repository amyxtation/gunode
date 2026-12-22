<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('poller_settings', function (Blueprint $table) {
            $table->id();
            $table->string('base_url', 255);
            $table->text('api_token_encrypted')->nullable();
            $table->unsignedSmallInteger('sync_interval_minutes')->default(2);
            $table->boolean('verify_ssl')->default(true);
            $table->timestampTz('last_sync_at')->nullable();
            $table->boolean('last_sync_ok')->nullable();
            $table->text('last_sync_message')->nullable();
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('poller_settings');
    }
};
