<?php

namespace App\Console\Commands;

use App\Services\NativePollerService;
use Illuminate\Console\Command;

class PollDevicesCommand extends Command
{
    protected $signature = 'gunode:poll';

    protected $description = 'Poll all monitored network devices natively via ICMP/TCP and SNMPv2c';

    public function handle(NativePollerService $poller): int
    {
        $result = $poller->pollAll();
        $this->info($result['message']);

        return $result['ok'] ? self::SUCCESS : self::FAILURE;
    }
}
