<?php

namespace App\Console\Commands;

use App\Services\LibreNmsService;
use Illuminate\Console\Command;

class SyncLibreNmsCommand extends Command
{
    protected $signature = 'librenms:sync';

    protected $description = 'Sinkronisasi status dan telemetri perangkat jaringan dari LibreNMS API';

    public function handle(LibreNmsService $service): int
    {
        $result = $service->syncDevices();

        if (! $result['ok']) {
            $this->error($result['message']);

            return self::FAILURE;
        }

        $this->info($result['message']);

        return self::SUCCESS;
    }
}
