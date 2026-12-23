<?php

use Illuminate\Support\Facades\Schedule;

// Gunode Native Monitoring Engine — scheduled 1-minute device polling
Schedule::command('gunode:poll')
    ->everyMinute()
    ->withoutOverlapping();
