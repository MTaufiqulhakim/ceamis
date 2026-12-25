// Script opsional untuk membuat akun demo di project Supabase milikmu sendiri.
// Jalankan:
//   $env:SUPABASE_URL="https://xxxx.supabase.co"
//   $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
//   node setup-demo-accounts.mjs

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables first.");
  process.exit(1);
}

async function createUser(email, password, role, fullName) {
  const headers = {
    "Content-Type": "application/json",
    apikey: SERVICE_ROLE_KEY,
  };
  if (!SERVICE_ROLE_KEY.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${SERVICE_ROLE_KEY}`;
  }
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role },
    }),
  });
  const data = await res.json();
  if (res.ok) {
    console.log(`✅ Created: ${email} (${role})`);
  } else {
    console.log(`❌ Failed: ${email} →`, data.msg || data.message || JSON.stringify(data));
  }
}

async function main() {
  console.log("🚀 Creating demo accounts...\n");
  await createUser("user@ceamis.id", "user123456", "user", "Demo User CEAMIS");
  await createUser("admin@ceamis.id", "admin123456", "admin", "Admin CEAMIS");
  console.log("\n✅ Done! Anda sekarang bisa login dengan akun-akun di atas.");
}

main();
