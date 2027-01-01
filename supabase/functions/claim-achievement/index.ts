// Supabase Edge Function: claim-achievement
// Verifies achievement requirements server-side from the user's match history before granting.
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
  const achievementId = String(body?.achievementId || '').slice(0, 64);
  if (!achievementId) return json(400, { error: 'achievementId required' });

  const admin = createClient(url, serviceKey);

  const { data: achievement, error: achErr } = await admin
    .from('achievements').select('*').eq('id', achievementId).maybeSingle();
  if (achErr || !achievement) return json(404, { error: 'Achievement not found' });

  const { data: existing } = await admin
    .from('player_achievements')
    .select('achievement_id, claimed_at')
    .eq('user_id', user.id)
    .eq('achievement_id', achievementId)
    .maybeSingle();
  if (existing) return json(200, { ok: true, alreadyClaimed: true, achievementId });

  const { data: matches, error: mErr } = await admin
    .from('matches')
    .select('won, kills, headshots, plants, defuses, score_home, score_away')
    .eq('user_id', user.id)
    .limit(2000);
  if (mErr) return json(500, { error: 'Failed to read match history' });

  const rows = matches || [];
  const totals = {
    matches: rows.length,
    wins: rows.filter((r) => r.won).length,
    headshots: rows.reduce((s, r) => s + (r.headshots || 0), 0),
    plants: rows.reduce((s, r) => s + (r.plants || 0), 0),
    defuses: rows.reduce((s, r) => s + (r.defuses || 0), 0),
    match_kills: rows.reduce((s, r) => Math.max(s, r.kills || 0), 0),
    shutout: rows.filter((r) => r.won && r.score_home > 0 && r.score_away === 0).length,
  };

  const reqMeta = achievement.requirement || {};
  const type = String(reqMeta.type || '');
  const gte = Number(reqMeta.gte || 0);
  const actual = Number(totals[type as keyof typeof totals] ?? 0);

  if (type === 'match_kills') {
    const { data: latest } = await admin
      .from('matches').select('kills').eq('user_id', user.id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if ((latest?.kills || 0) < gte) return json(422, { error: 'Requirement not met', actual: latest?.kills || 0, required: gte });
  } else if (!type || actual < gte) {
    return json(422, { error: 'Requirement not met', actual, required: gte });
  }

  const { error: insErr } = await admin.from('player_achievements').insert({
    user_id: user.id,
    achievement_id: achievementId,
  });
  if (insErr && !String(insErr.message).includes('duplicate')) {
    return json(500, { error: insErr.message });
  }

  return json(200, { ok: true, achievementId, points: achievement.points, totals });
});
