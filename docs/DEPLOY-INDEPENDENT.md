# Panduan Deploy Mandiri CEAMIS (100% Akun Pribadi)

Panduan ini membantu kamu men-deploy seluruh arsitektur CEAMIS (**Supabase + AI Service + Backend NestJS + Frontend Next.js**) secara mandiri di akun milikmu sendiri—tanpa ketergantungan pada akun teman tim mana pun.

---

## 0. Buat Repo GitHub Bersih (`MTaufiqulhakim/ceamis`)

Karena di riwayat Git lama file `.env` sempat ter-commit, push menggunakan **orphan commit** agar repo baru 100% bersih:

```powershell
cd "C:\latihan\dicoding\project capstone\ceamis_capstone"
git checkout --orphan clean-main
git add -A
git commit -m "feat: CEAMIS unified 3-service AI personal finance platform"
git remote add portfolio https://github.com/MTaufiqulhakim/ceamis.git
git push -u portfolio clean-main:main
git checkout feat/full-ai-integration
```

---

## 1. Buat Database & Auth di Akun Supabase Pribadimu (Gratis, 3 Menit)

Agar tidak memakai Supabase milik teman tim:

1. Buka https://supabase.com/dashboard → **New Project** (nama bebas, misal `ceamis-db`, pilih region **Singapore** / terdekat, simpan *Database Password*).
2. Setelah project siap, buka menu **SQL Editor → New Query**.
3. Copy-paste seluruh isi file **`docs/supabase_full_setup.sql`** lalu klik **Run** (sekali klik langsung membuat semua tabel core + kolom Model 3 + semua tabel Prisma + trigger + RLS).
4. *(Rekomendasi untuk demo portofolio)* Buka **Authentication → Providers → Email** → matikan **Confirm email** lalu Save, agar recruiter/penguji bisa langsung daftar dan masuk Onboarding tanpa menunggu email verifikasi.
5. Catat 4 nilai berikut dari Supabase Dashboard:
   - **Project Settings → API:**
     - `SUPABASE_URL` (Project URL)
     - `SUPABASE_ANON_KEY` (`anon` / `public` key)
     - `SUPABASE_SERVICE_ROLE_KEY` (`service_role` secret key)
   - **Connect → Connection String (URI):**
     - `DATABASE_URL` (pilih Transaction Pooler / Session Pooler, ganti `[YOUR-PASSWORD]` dengan password DB kamu).
6. *(Opsional)* Buat akun demo (`user@ceamis.id` / `user123456`) dengan menjalankan `frontend/setup-demo-accounts.mjs`:
   ```powershell
   cd "C:\latihan\dicoding\project capstone\ceamis_capstone\frontend"
   $env:SUPABASE_URL="https://xxxx.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
   node setup-demo-accounts.mjs
   ```

---

## 2. Deploy AI Service (`ai-service/`) ke HuggingFace Spaces

AI Service berjalan **tanpa TensorFlow** (Model 3 pure-NumPy, cold-start ~6 detik).

1. Buka Space milikmu: `https://huggingface.co/spaces/MTaufiqulhakim/ceamis-ai-service` (atau buat Docker Space baru).
2. Pastikan di `README.md` Space (YAML frontmatter) terpasang:
   ```yaml
   sdk: docker
   app_port: 8000
   ```
3. Push isi folder `ai-service/` ke Space tersebut (tanpa `.env`).
4. Di **Settings → Variables and secrets → Repository secrets**, isi:
   - `GEMINI_API_KEY` *(key baru dari Google AI Studio)*
   - `GROQ_API_KEY` *(key baru dari Groq Console)*
   - `SUPABASE_URL` *(dari Supabase barumu)*
   - `SUPABASE_SERVICE_ROLE_KEY` *(dari Supabase barumu)*
   Dan **Variables**:
   - `PRIMARY_LLM` = `gemini`
   - `GEMINI_MODEL` = `gemini-2.5-flash`
   - `GROQ_MODEL` = `openai/gpt-oss-20b`
   - `MAX_OUTPUT_TOKENS` = `4096`
   - `LLM_TEMPERATURE` = `0.7`
   - `MAX_HISTORY_MESSAGES` = `10`
5. Tunggu **Running**, lalu cek `https://mtaufiqulhakim-ceamis-ai-service.hf.space/health` → `{"status":"ok"}`.

---

## 3. Deploy Backend NestJS (`backend/`) ke HuggingFace Space Baru Milikmu

`backend/Dockerfile` sudah siap untuk Docker SDK HuggingFace Spaces (`PORT=7860`).

1. Buka **HuggingFace → New Space**:
   - **Space name:** `ceamis-backend` (URL: `https://mtaufiqulhakim-ceamis-backend.hf.space`)
   - **SDK:** `Docker` (Blank template)
2. Push isi folder `backend/` ke Space tersebut (tanpa `node_modules/`, tanpa `dist/`, tanpa `.env`).
3. Di **Settings → Repository secrets**, isi:
   - `SUPABASE_URL` *(dari Supabase barumu)*
   - `SUPABASE_ANON_KEY` *(dari Supabase barumu)*
   - `SUPABASE_SERVICE_ROLE_KEY` *(dari Supabase barumu)*
   Dan **Variables**:
   - `NODE_ENV` = `production`
   - `AI_SERVICE_URL` = `https://mtaufiqulhakim-ceamis-ai-service.hf.space`
   - `FRONTEND_URL` = `http://localhost:3000` *(akan ditambah domain Vercel di Langkah 4)*
4. Tunggu **Running**, lalu cek:
   `https://mtaufiqulhakim-ceamis-backend.hf.space/api/v1/ai/education/modules` → harus mengembalikan 12 modul AI.

---

## 4. Deploy Frontend Next.js (`frontend/`) di Akun Vercel Milikmu

1. Login ke https://vercel.com memakai akun GitHub `MTaufiqulhakim`.
2. Klik **Add New… → Project** → **Import** repo `MTaufiqulhakim/ceamis`.
3. Di **Configure Project**:
   - **Framework Preset:** `Next.js`
   - **Root Directory:** klik *Edit* → pilih **`frontend`**
4. Tambahkan **Environment Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL` *(dari Supabase barumu)*
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` *(dari Supabase barumu)*
   - `NEXT_PUBLIC_BACKEND_URL` = `https://mtaufiqulhakim-ceamis-backend.hf.space/api/v1`
   - `DATABASE_URL` *(dari Supabase barumu)*
   - `NEXT_PUBLIC_SITE_URL` = `https://<domain-vercel-kamu>.vercel.app`
5. Klik **Deploy**.
6. **Finishing CORS & Auth:**
   - Di HF Space `ceamis-backend` → **Settings → Variables** → perbarui:
     `FRONTEND_URL` = `https://<domain-vercel-kamu>.vercel.app,http://localhost:3000`
   - Di **Supabase Dashboard → Authentication → URL Configuration**, set *Site URL* ke `https://<domain-vercel-kamu>.vercel.app` dan tambahkan `https://<domain-vercel-kamu>.vercel.app/auth/callback` ke *Redirect URLs*.

---

## Menjalankan Secara Lokal (3 Terminal)

```powershell
# Terminal 1 — AI Service (port 8000)
cd "C:\latihan\dicoding\project capstone\ceamis_capstone\ai-service"
uvicorn app.main:app --reload --port 8000

# Terminal 2 — Backend NestJS (port 3001)
cd "C:\latihan\dicoding\project capstone\ceamis_capstone\backend"
$env:AI_SERVICE_URL="http://localhost:8000"
npm run start:dev

# Terminal 3 — Frontend Next.js (port 3000)
cd "C:\latihan\dicoding\project capstone\ceamis_capstone\frontend"
npm run dev
```
