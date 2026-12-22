# PRD 01: Product Overview & UI/UX Design
**Proyek:** NetVault — Unified Network Documentation, IPAM & Monitoring Hub  
**Studi Kasus:** Operasional Infrastruktur Site A & Site B  
**Tech Stack:** Next.js (Frontend), Laravel (Backend API), PostgreSQL (Database)

---

## 1. Tujuan Produk & Latar Belakang
Saat ini pencatatan topologi jaringan, IP Address Management (IPAM), dan kredensial perangkat (Router, Switch, Server, NAS) di Site A dan Site B masih dilakukan secara manual di Google Sheets, sementara status monitoring terpisah di LibreNMS.

**Tujuan Utama:**
1. Menggabungkan seluruh dokumentasi jaringan dan monitoring ke dalam satu aplikasi terpusat (*Single Pane of Glass*).
2. Mengeliminasi risiko konflik IP dan kehilangan informasi kredensial.
3. Menyajikan antarmuka yang **bersih (clean), simpel, dan mudah dipahami** oleh pengguna non-teknis maupun tim IT saat terjadi kendala.

---

## 2. Prinsip Desain UI/UX (Simple & Clean)
* **Visual First, Text Second:** Gunakan indikator warna yang jelas (Hijau = Online/Available, Merah = Offline/Used, Kuning = Reserved/Warning) daripada paragraf panjang.
* **Progressive Disclosure:** Di layar utama hanya tampilkan informasi penting. Detail teknis (seperti spesifikasi port, kredensial, dan log) baru muncul di *Slide-over Panel* (drawer di sisi kanan) saat sebuah perangkat diklik.
* **Context Switcher yang Jelas:** Pengguna bisa dengan mudah berpindah konteks antara `All Sites`, `Site A`, dan `Site B` lewat dropdown global di bagian atas layar.
* **Clean Aesthetics:**
  * Palet warna netral (Putih/Abu-abu terang untuk Light Mode, atau Slate gelap yang lembut untuk Dark Mode) dengan satu warna aksen utama (Biru/Indigo).
  * Menggunakan tipografi modern yang mudah dibaca (`Inter` untuk teks UI, `JetBrains Mono` khusus untuk alamat IP, CIDR, dan password).

---

## 3. Struktur Navigasi Utama (Sidebar)
Menu navigasi dibuat sesederhana mungkin (hanya 5 menu utama):
1. **Dashboard** — Ringkasan kesehatan Site A & Site B + daftar perangkat bermasalah.
2. **Topologi** — Peta jaringan interaktif (create/edit/delete diagram antar site).
3. **IPAM** — Pengelolaan Subnet/VLAN dan visualisasi kotak-kotak (*grid*) status IP.
4. **Perangkat & Kredensial** — Daftar inventaris (Router, Switch, Server, NAS) dan brankas akses.
5. **Pengaturan & Log** — Integrasi LibreNMS, manajemen user, dan *Audit Log*.

---

## 4. Spesifikasi Halaman Utama

### A. Dashboard
* **Summary Cards (4 kartu):** Total Perangkat, Online (Hijau), Offline/Alert (Merah), Total IP Terpakai.
* **Site Health Widget:** Dua kartu berdampingan (`Site A` & `Site B`) yang menampilkan rasio perangkat online dan status link interkoneksi antar-site.
* **Recent Issues:** Tabel ringkas maksimal 5 baris berisi perangkat yang sedang *down* (diambil dari LibreNMS).

### B. Topologi Interaktif (`@xyflow/react`)
* **Mode View vs. Mode Edit:** Secara default terbuka dalam *Mode View* agar pengguna biasa tidak sengaja menggeser perangkat. Tombol *"Edit Topologi"* mengaktifkan fitur *drag-and-drop*, tambah perangkat, dan tarik kabel (*edge*).
* **Interaksi Sederhana:**
  * Klik sebuah perangkat (node) → membuka *Side Panel* berisi: Nama, Tipe, IP Management, Status LibreNMS (Live), dan tombol cepat *"Lihat Kredensial"*.
  * Warna garis penghubung otomatis berubah merah jika perangkat di salah satu ujungnya berstatus *down*.

### C. IPAM (Visual IP Grid)
* Di sisi kiri: Daftar VLAN/Subnet yang dikelompokkan berdasarkan Site A dan Site B.
* Di sisi kanan: **Visual Grid** (kotak-kotak IP `.1` sampai `.254` untuk `/24`).
  * Klik kotak **Hijau (Available)** → langsung muncul modal *"Alokasikan IP ke Perangkat"*.
  * Klik kotak **Merah (Used)** → menampilkan nama perangkat pemakai IP tersebut dan pintasan ke detail perangkat.

### D. Kredensial (Aman & Tidak Membingungkan)
* Password selalu tampil tersamarkan (`••••••••`).
* Tombol **Salin (Copy)** dan **Lihat (Eye icon)** terpisah secara jelas.
* Saat user menekan tombol *Lihat*, sistem meminta konfirmasi singkat atau langsung mencatat aktivitas ke *Audit Log* di belakang layar.