# PRD 02: Database Schema & Architecture (PostgreSQL)

## 1. Keunggulan PostgreSQL untuk Proyek Ini
Database **PostgreSQL** dipilih karena dukungan tipe data jaringan bawaan (**`INET`** dan **`CIDR`**), yang memungkinkan validasi format alamat IP, subnet, serta pencegahan duplikasi IP dilakukan secara ketat dan akurat di level database.

---

## 2. Daftar Tabel & Relasi

### 1. `users`
Menyimpan akun pengguna sistem.
* `id` (BIGSERIAL, PK)
* `name` (VARCHAR)
* `email` (VARCHAR, UNIQUE)
* `password` (VARCHAR - hashed bcrypt/argon2)
* `role` (VARCHAR - `admin`, `operator`, `viewer`)
* `created_at`, `updated_at` (TIMESTAMP)

### 2. `sites`
Menyimpan lokasi fisik (Site A, Site B).
* `id` (BIGSERIAL, PK)
* `name` (VARCHAR) — contoh: `Site A (HQ)`, `Site B (Branch)`
* `code` (VARCHAR, UNIQUE) — contoh: `SITE-A`, `SITE-B`
* `address` (TEXT, NULLABLE)
* `description` (TEXT, NULLABLE)
* `created_at`, `updated_at`

### 3. `subnets` (IPAM Network Blocks)
Menyimpan blok jaringan/VLAN per site.
* `id` (BIGSERIAL, PK)
* `site_id` (BIGINT, FK → `sites.id`)
* `name` (VARCHAR) — contoh: `VLAN 10 - Management Site A`
* `vlan_id` (INT, NULLABLE)
* `cidr` (CIDR, UNIQUE) — contoh: `10.10.10.0/24`
* `gateway` (INET, NULLABLE)
* `dns_servers` (VARCHAR, NULLABLE)
* `description` (TEXT, NULLABLE)
* `created_at`, `updated_at`

### 4. `devices`
Inventaris perangkat jaringan, server, dan NAS.
* `id` (BIGSERIAL, PK)
* `site_id` (BIGINT, FK → `sites.id`)
* `name` (VARCHAR) — contoh: `Core-Router-SiteA`
* `type` (VARCHAR) — `router`, `switch`, `server`, `nas`, `ap`, `firewall`
* `vendor` (VARCHAR, NULLABLE) — contoh: `MikroTik`, `Synology`, `Dell`
* `model` (VARCHAR, NULLABLE)
* `serial_number` (VARCHAR, NULLABLE)
* `primary_ip` (INET, NULLABLE)
* `librenms_device_id` (INT, UNIQUE, NULLABLE) — Jembatan ke API LibreNMS
* `status` (VARCHAR) — `up`, `down`, `unknown` (di-sync dari LibreNMS)
* `last_polled_at` (TIMESTAMP, NULLABLE)
* `notes` (TEXT, NULLABLE)
* `created_at`, `updated_at`

### 5. `ip_addresses`
Pencatatan detail alokasi setiap IP di dalam subnet.
* `id` (BIGSERIAL, PK)
* `subnet_id` (BIGINT, FK → `subnets.id` ON DELETE CASCADE)
* `device_id` (BIGINT, FK → `devices.id` ON DELETE SET NULL, NULLABLE)
* `ip_address` (INET, UNIQUE) — contoh: `10.10.10.5`
* `status` (VARCHAR) — `available`, `used`, `reserved`, `dhcp`
* `label` (VARCHAR, NULLABLE) — contoh: `iDRAC Server 01`
* `created_at`, `updated_at`

### 6. `credentials`
Brankas akses perangkat (terenkripsi AES-256).
* `id` (BIGSERIAL, PK)
* `device_id` (BIGINT, FK → `devices.id` ON DELETE CASCADE)
* `access_type` (VARCHAR) — `SSH`, `Winbox`, `WebGUI`, `IPMI`, `SMB/NAS`, `SNMP`
* `port` (INT, NULLABLE)
* `username` (VARCHAR)
* `password_encrypted` (TEXT) — dienkripsi oleh Laravel `Crypt::encryptString`
* `notes` (TEXT, NULLABLE)
* `created_at`, `updated_at`

### 7. `topologies`
Menyimpan daftar halaman/canvas topologi (misal: Topologi Site A, Site B, Interkoneksi).
* `id` (BIGSERIAL, PK)
* `site_id` (BIGINT, FK → `sites.id`, NULLABLE jika topologi gabungan/interkoneksi)
* `name` (VARCHAR)
* `description` (TEXT, NULLABLE)
* `nodes_json` (JSONB) — menyimpan daftar perangkat dan koordinat `x, y` untuk React Flow
* `edges_json` (JSONB) — menyimpan garis penghubung, label port (misal `ether1 -> Gi0/1`)
* `created_at`, `updated_at`

### 8. `audit_logs`
Mencatat semua aktivitas sensitif (terutama akses password).
* `id` (BIGSERIAL, PK)
* `user_id` (BIGINT, FK → `users.id`)
* `action` (VARCHAR) — contoh: `reveal_password`, `copy_password`, `delete_device`
* `target_type` (VARCHAR) — contoh: `Credential`, `Device`
* `target_id` (BIGINT)
* `ip_address` (INET)
* `created_at` (TIMESTAMP)

---

## 3. Strategi Indexing & Integritas
* Index unik pada `ip_addresses.ip_address` dan `subnets.cidr` untuk mencegah konflik IP secara mutlak.
* Index pada `devices.site_id` dan `devices.librenms_device_id` agar proses *filtering* site dan sinkronisasi API LibreNMS berjalan cepat.