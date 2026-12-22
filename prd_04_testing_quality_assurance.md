# PRD 04: Testing & Quality Assurance Plan

## 1. Tujuan Pengujian
Memastikan seluruh fitur berjalan akurat, tidak ada konflik alamat IP, password tersimpan aman (tidak bocor dalam bentuk *plain text*), dan UI tetap responsif saat digunakan oleh tim operasional.

---

## 2. Backend Testing (Laravel / Pest / PHPUnit)

### A. Unit & Feature Tests Prioritas
* **IPAM Conflict Prevention:**
  * Uji menambahkan dua perangkat dengan IP yang sama di subnet yang sama → harus ditolak dengan HTTP `422 Unprocessable Entity`.
  * Uji menambahkan IP di luar rentang CIDR subnetnya → harus ditolak.
* **Credentials Encryption & Audit Log:**
  * Pastikan kolom `password_encrypted` di database **tidak sama** dengan input password asli.
  * Uji endpoint `/reveal`: pastikan mengembalikan password asli **dan** menambahkan 1 baris baru di tabel `audit_logs`.
* **Role-Based Access Control (RBAC):**
  * Pastikan user dengan role `viewer` mendapat HTTP `403 Forbidden` saat mencoba memanggil `/api/credentials/{id}/reveal` atau `DELETE /api/devices/{id}`.
* **Mocking LibreNMS API:**
  * Gunakan `Http::fake()` untuk mensimulasikan respons JSON dari LibreNMS (skenario normal, skenario device *down*, dan skenario API LibreNMS *timeout*) tanpa harus bergantung pada server produksi saat testing.

---

## 3. Frontend Testing & UX Checklist (Next.js)
* **Responsivitas & Kebersihan UI:**
  * Pastikan tabel IPAM dan dashboard nyaman dibaca di layar laptop (`1366x768`) maupun monitor desktop (`1920x1080`).
* **Topologi (React Flow):**
  * Uji alur *Create → Drag & Drop → Save → Refresh halaman*. Pastikan posisi perangkat dan garis kabel tidak berubah setelah di-*refresh*.
  * Pastikan pengguna tidak sengaja menggeser node saat berada di *Mode View*.
* **Empty States & Loading States:**
  * Tampilkan skeleton loader yang rapi saat data sedang dimuat.
  * Tampilkan pesan ramah jika subnet belum memiliki perangkat atau jika LibreNMS sedang tidak bisa dijangkau.

---

## 4. Security Checklist Sebelum Rilis
* [ ] CORS hanya mengizinkan origin domain Next.js produksi.
* [ ] Tidak ada *API Token* LibreNMS yang ter-ekspos ke sisi frontend (browser).
* [ ] Seluruh password kredensial menggunakan HTTPS saat dikirim antara browser dan API.
* [ ] Validasi input aktif di semua form CRUD.