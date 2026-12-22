# PRD 05: Deployment & Operations Guide (Ubuntu Server)

## 1. Lingkungan Server (Target)
* **OS:** Ubuntu Server 22.04 LTS / 24.04 LTS (di-host di jaringan internal kantor agar bisa menjangkau LibreNMS).
* **Arsitektur Container:** Docker & Docker Compose (agar instalasi bersih dan mudah di-backup).

---

## 2. Arsitektur Layanan (Docker Compose)
Satu file `docker-compose.yml` menjalankan 4 container utama:
1. **`nginx` (Reverse Proxy):** Pintu masuk tunggal (Port 80/443).
   * Mengarahkan `/` ke container `nextjs`.
   * Mengarahkan `/api` ke container `laravel`.
2. **`nextjs`:** Aplikasi frontend Next.js (production build).
3. **`laravel`:** Aplikasi backend PHP-FPM + Laravel Scheduler.
4. **`postgres`:** Database PostgreSQL dengan volume persisten (`pg_data`).

---

## 3. Langkah Deployment Singkat
1. Clone repository ke `/opt/netvault`.
2. Salin `.env.example` menjadi `.env` pada folder backend dan frontend.
   * Isi kredensial PostgreSQL, `LIBRENMS_BASE_URL`, dan `LIBRENMS_API_TOKEN`.
   * Jalankan `php artisan key:generate` dan **simpan `APP_KEY` di tempat sangat aman** (tanpa kunci ini, seluruh password perangkat di database tidak akan bisa didekripsi).
3. Jalankan container: `docker compose up -d --build`.
4. Jalankan migrasi database: `docker compose exec laravel php artisan migrate --force`.
5. Jalankan *scheduler* di cron Ubuntu host untuk sync LibreNMS otomatis tiap menit:
   ```bash
   * * * * * cd /opt/netvault && docker compose exec -T laravel php artisan schedule:run >> /dev/null 2>&1
   ```

---

## 4. Strategi Backup & Pemulihan (WAJIB)
Karena aplikasi ini menyimpan dokumentasi jaringan dan *credential vault* perusahaan:
* **Backup Database Otomatis:** Buat cron job setiap malam pukul 02.00 untuk menjalankan `pg_dump` dan menyimpan file `.sql.gz` ke lokasi terpisah (misalnya ke NAS Site B).
* **Backup `APP_KEY`:** Simpan salinan file `.env` backend secara terpisah dari server aplikasi. Jika server rusak, Anda cukup memulihkan `pg_dump` + `APP_KEY` yang sama untuk mengembalikan seluruh data kredensial dengan utuh.