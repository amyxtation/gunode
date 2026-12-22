# PRD 03: Backend API & LibreNMS Integration (Laravel)

## 1. Arsitektur Backend
Laravel berperan sebagai **RESTful API Server** menggunakan **Laravel Sanctum** untuk autentikasi token/cookie dengan frontend Next.js.

---

## 2. Daftar Endpoint API Utama

### Autentikasi
* `POST /api/login` — Autentikasi user & terbitkan token.
* `POST /api/logout` — Hapus sesi/token.
* `GET /api/me` — Data profil dan role user aktif.

### Dashboard & Sites
* `GET /api/dashboard/summary` — Mengembalikan statistik total device, up/down per site, dan persentase penggunaan IP.
* `GET /api/sites` | `POST /api/sites` | `PUT /api/sites/{id}` | `DELETE /api/sites/{id}`

### Topologi (CRUD)
* `GET /api/topologies` — Daftar semua topologi.
* `GET /api/topologies/{id}` — Mengambil `nodes_json`, `edges_json`, beserta status *live* (`up`/`down`) tiap device di dalamnya.
* `POST /api/topologies` — Buat topologi baru.
* `PUT /api/topologies/{id}` — Simpan perubahan posisi *node* dan *edge* dari React Flow.
* `DELETE /api/topologies/{id}`

### IPAM & Subnets (CRUD)
* `GET /api/subnets` | `POST /api/subnets` | `DELETE /api/subnets/{id}`
* `GET /api/subnets/{id}/grid` — Menghasilkan daftar IP lengkap dalam blok CIDR beserta statusnya (`available`, `used`, `reserved`) untuk ditampilkan sebagai grid di Next.js.
* `POST /api/ip-addresses` — Alokasikan IP ke perangkat (terdapat validasi *anti-conflict*).
* `PUT /api/ip-addresses/{id}` | `DELETE /api/ip-addresses/{id}`

### Devices & Credentials (CRUD + Security)
* `GET /api/devices` | `POST /api/devices` | `GET /api/devices/{id}` | `PUT /api/devices/{id}` | `DELETE /api/devices/{id}`
* `GET /api/devices/{id}/credentials` — Menampilkan daftar akses **tanpa** field password asli (hanya metadata).
* `POST /api/credentials` — Simpan kredensial baru (password otomatis dienkripsi).
* `POST /api/credentials/{id}/reveal` — Mendekripsi password, mengembalikannya ke frontend, dan **wajib mencatat ke `audit_logs`**.
* `DELETE /api/credentials/{id}`

---

## 3. Strategi Integrasi LibreNMS API
Agar aplikasi tidak membebani server LibreNMS saat banyak user membuka halaman, komunikasi ke LibreNMS dilakukan melalui **Background Sync**.

* **Konfigurasi (`.env`):**
  ```env
  LIBRENMS_BASE_URL=http://10.10.10.2/api/v0
  LIBRENMS_API_TOKEN=your_secret_token
  ```
* **Laravel Artisan Command (`php artisan librenms:sync`):**
  1. Memanggil `GET /api/v0/devices` di LibreNMS menggunakan header `X-Auth-Token`.
  2. Mencocokkan berdasarkan `librenms_device_id` di tabel `devices`.
  3. Memperbarui kolom `status` (`up` jika `status == 1`, `down` jika `status == 0`) dan `last_polled_at`.
* **Penjadwalan:** Dijalankan otomatis oleh **Laravel Scheduler** setiap **1 atau 2 menit**.
* **Endpoint Manual Sync:** `POST /api/librenms/sync` agar admin bisa menekan tombol *"Refresh Status Sekarang"* di UI jika diperlukan.

---

## 4. Keamanan Kredensial & RBAC
* Gunakan **Laravel Policies/Middleware** untuk membatasi aksi:
  * `viewer`: Hanya bisa melihat topologi, IPAM, dan status monitoring (tidak bisa edit/hapus atau *reveal* password).
  * `operator`: Bisa mengelola IPAM, topologi, dan *reveal* password (tercatat di log).
  * `admin`: Akses penuh termasuk manajemen user, hapus perangkat, dan melihat `audit_logs`.
* Enkripsi password menggunakan **`APP_KEY`** Laravel (AES-256-CBC). Jangan pernah menaruh `password_encrypted` atau hasil dekripsi di dalam file log Laravel.