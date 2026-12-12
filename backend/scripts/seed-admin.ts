import { hashPassword } from '../lib/auth.js';
import { createSupabase } from '../lib/supabase.js';

const username = (process.env.DEMO_ADMIN_USERNAME || process.argv[2] || 'admin').trim().toLowerCase();
const password = process.env.DEMO_ADMIN_PASSWORD || process.argv[3] || '';

if (!username || username.length > 64) {
  throw new Error('Username tidak valid (1..64 karakter).');
}
if (password.length < 10) {
  throw new Error('Isi DEMO_ADMIN_PASSWORD minimal 10 karakter (env atau argumen CLI ke-2).');
}

const db = createSupabase(process.env);
const result = await db.rpc('dc_upsert_user', {
  p_username: username,
  p_password_hash: hashPassword(password),
  p_role: 'admin',
});

console.log('Admin account seeded:', JSON.stringify(result));
