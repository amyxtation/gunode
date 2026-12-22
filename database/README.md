# Gunode — PostgreSQL 16 Database Infrastructure (PRD 02)

Infrastruktur database PostgreSQL untuk **Gunode** menggunakan tipe data jaringan bawaan PostgreSQL (`INET` & `CIDR`) serta `JSONB` untuk menyimpan topologi interaktif, alokasi IPAM anti-konflik, brankas kredensial terenkripsi, audit log, dan *time-series* mirroring LibreNMS.

## Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ audit_logs : records
    sites ||--o{ subnets : contains
    sites ||--o{ devices : hosts
    sites ||--o{ topologies : scopes
    subnets ||--o{ ip_addresses : allocates
    devices ||--o{ ip_addresses : uses
    devices ||--o{ credentials : secures
    devices ||--o{ device_telemetry_snapshots : polls
    devices ||--o{ librenms_alerts : triggers
```

## Struktur File

- `docker-compose.yml` — Service `postgres:16-alpine` (dengan volume persisten `gunode_pg_data` & healthcheck) + opsional `pgadmin` (`--profile tools`).
- `database/init/01_schema.sql` — DDL lengkap 10 tabel, trigger validasi CIDR, GiST non-overlapping CIDR exclusion, index performa, dan 3 operational views.
- `database/init/02_seed.sql` — Seed data idempoten untuk `Site A (HQ)` dan `Site B (Branch)`.
- `database/tests/verify_constraints.sql` — Suite pengujian integritas & anti-konflik IP (transaksional + rollback otomatis).
- `database/scripts/backup.sh` & `restore.sh` — Skrip backup/restore `pg_dump` terkompresi (`.sql.gz`) untuk server produksi Ubuntu.
- `database/scripts/verify-db.ps1` — Helper PowerShell untuk menyalakan PostgreSQL lokal dan menjalankan verifikasi otomatis.

## Jaminan Integritas Jaringan (Level Database)

1. **Anti-Konflik IP Mutlak:** `UNIQUE (ip_address)` dengan tipe native `INET` (`masklen = 32`).
2. **Validasi Host Dalam CIDR:** Trigger `trg_ip_addresses_validate_cidr` menolak IP yang berada di luar rentang `subnets.cidr`, termasuk alamat *network* (`.0`) dan *broadcast* (`.255`).
3. **Anti-Overlap Subnet:** Constraint `EXCLUDE USING gist (cidr inet_ops WITH &&)` mencegah blok CIDR saling tumpang tindih (misal menolak `10.10.10.0/25` bila `10.10.10.0/24` sudah ada).
4. **Gateway Dalam Subnet:** Check constraint memastikan `gateway << cidr`.
5. **Indexing Cepat:** Index pada `devices.site_id`, `devices.librenms_device_id`, `ip_addresses.subnet_id`, `audit_logs.created_at DESC`, `device_telemetry_snapshots(device_id, polled_at DESC)`, dan `GIN` pada `topologies.nodes_json` / `edges_json`.

## Cara Menjalankan & Memverifikasi

### Opsi A (Direkomendasikan di Windows — Ringan, Tanpa Docker Desktop)
Menggunakan **PostgreSQL 16.8 Native Portable** di `C:\laragon\bin\postgresql\postgresql-16.8` (~25–40 MB RAM, tanpa VM):

1. Jalankan PostgreSQL + inisialisasi schema/seed + verifikasi seluruh constraint otomatis:
   ```powershell
   .\database\scripts\verify-db.ps1
   ```
2. Kontrol harian:
   ```powershell
   .\database\scripts\pg-start.ps1   # Nyalakan PostgreSQL 16
   .\database\scripts\pg-status.ps1  # Cek status, RAM & ringkasan site
   .\database\scripts\pg-stop.ps1    # Matikan PostgreSQL 16
   ```

### Opsi B (Ubuntu Server / Docker Compose — PRD 05)
1. Salin template environment:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Jalankan PostgreSQL 16 via Docker Compose dan verifikasi:
   ```powershell
   .\database\scripts\verify-db.ps1 -UseDocker
   ```
3. *(Opsional)* Jalankan pgAdmin di `http://localhost:5050`:
   ```powershell
   docker compose --profile tools up -d
   ```
