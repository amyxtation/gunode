<?php

use Illuminate\Support\Facades\Schedule;

// PRD 03 Section 3: Background sync LibreNMS automatically every 2 minutes
Schedule::command('librenms:sync')
    ->everyTwoMinutes()
    ->withoutOverlapping();
