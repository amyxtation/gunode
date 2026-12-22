<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed default application login accounts only (clean production/starting state).
     */
    public function run(): void
    {
        User::updateOrCreate(
            ['username' => 'admin'],
            [
                'name' => 'Administrator',
                'email' => 'admin@gunode.local',
                'password' => Hash::make('password123'),
                'role' => 'admin',
            ]
        );

        User::updateOrCreate(
            ['username' => 'operator'],
            [
                'name' => 'Operator NOC',
                'email' => 'operator@gunode.local',
                'password' => Hash::make('password123'),
                'role' => 'operator',
            ]
        );

        User::updateOrCreate(
            ['username' => 'viewer'],
            [
                'name' => 'Viewer',
                'email' => 'viewer@gunode.local',
                'password' => Hash::make('password123'),
                'role' => 'viewer',
            ]
        );
    }
}
