<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement(
                "ALTER TABLE sites ALTER COLUMN public_ip TYPE VARCHAR(43) USING CASE WHEN public_ip IS NULL THEN NULL WHEN masklen(public_ip) = 32 THEN host(public_ip) || '/32' ELSE public_ip::text END"
            );
            DB::statement(
                "ALTER TABLE sites ADD CONSTRAINT ck_sites_public_ip_cidr CHECK (public_ip IS NULL OR public_ip ~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])/(3[0-2]|[12]?[0-9])$')"
            );
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE sites DROP CONSTRAINT IF EXISTS ck_sites_public_ip_cidr');
            DB::statement('ALTER TABLE sites ALTER COLUMN public_ip TYPE inet USING public_ip::inet');
        }
    }
};
