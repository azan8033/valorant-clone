// Supabase Edge Function: profile-sync
// Upserts the authenticated user's profile row and cloud settings payload.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return json(401, { error: 'Missing bearer token' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json(401, { error: 'Invalid session' });
  const user = userData.user;

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON body' }); }
  if (!body || typeof body !== 'object') return json(400, { error: 'Invalid payload' });

  const displayName = String(body.displayName || 'Player').trim().slice(0, 24) || 'Player';
  const xp = Math.max(0, Math.min(10000000, Number.parseInt(String(body.xp ?? 0), 10) || 0));
  const level = Math.max(1, Math.min(10000, 1 + Math.floor(xp / 1000)));
  const cosmetics = {
    gunBuddy: typeof body.cosmetics?.gunBuddy === 'string' ? body.cosmetics.gunBuddy.slice(0, 32) : null,
    skinTier: Math.max(1, Math.min(3, Number.parseInt(String(body.cosmetics?.skinTier ?? 1), 10) || 1)),
    meleeVariant: body.cosmetics?.meleeVariant === 'katana' ? 'katana' : 'knife',
  };

  const admin = createClient(url, serviceKey);

  const { error: profErr } = await admin.from('profiles').upsert({
    id: user.id, display_name: displayName, xp, level, cosmetics, updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (profErr) return json(500, { error: profErr.message });

  const settingsPayload = body.settings && typeof body.settings === 'object' ? body.settings : {};
  const serialized = JSON.stringify(settingsPayload);
  if (serialized.length <= 60000) {
    const { error: setErr } = await admin.from('settings').upsert({
      user_id: user.id, payload: settingsPayload, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (setErr) return json(500, { error: setErr.message });
  }

  await admin.from('leaderboard').update({ display_name: displayName }).eq('user_id', user.id);

  return json(200, { ok: true, profile: { displayName, xp, level, cosmetics } });
});
