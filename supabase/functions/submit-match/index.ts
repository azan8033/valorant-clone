// Supabase Edge Function: submit-match
// Auth: requires a valid user JWT (anonymous or OTP session). Rate limited (6 matches / 60s).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const int = (v: unknown, def = 0, min = 0, max = 100000) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
};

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

  const admin = createClient(url, serviceKey);

  // Rate limit: max 6 submissions per rolling 60 seconds.
  const { data: allowed, error: rlErr } = await admin.rpc('check_match_rate_limit', { p_user_id: user.id });
  if (rlErr) return json(500, { error: 'Rate limit check failed' });
  if (!allowed) return json(429, { error: 'Rate limit exceeded. Wait a minute before submitting again.' });

  const match = {
    user_id: user.id,
    client_match_id: String(body.clientMatchId || `cm-${Date.now()}`).slice(0, 80),
    mode: String(body.mode || 'unrated').slice(0, 32),
    map: String(body.map || 'ascent').slice(0, 32),
    agent: String(body.agent || 'duelist').slice(0, 32),
    difficulty: int(body.difficulty, 2, 1, 6),
    score_home: int(body.scoreHome, 0, 0, 63),
    score_away: int(body.scoreAway, 0, 0, 63),
    won: Boolean(body.won),
    kills: int(body.kills, 0, 0, 80),
    deaths: int(body.deaths, 0, 0, 80),
    assists: int(body.assists, 0, 0, 120),
    headshots: int(body.headshots, 0, 0, 80),
    damage: int(body.damage, 0, 0, 250000),
    plants: int(body.plants, 0, 0, 40),
    defuses: int(body.defuses, 0, 0, 40),
    duration_sec: int(body.durationSec, 0, 0, 14400),
  };

  // Anti-cheat validation.
  if (match.headshots > match.kills) return json(422, { error: 'Anti-cheat: headshots exceed kills' });
  if (match.won && match.score_home === 0 && match.mode !== 'deathmatch' && match.mode !== 'range') {
    return json(422, { error: 'Anti-cheat: inconsistent score' });
  }
  if (match.won && match.duration_sec > 0 && match.duration_sec < 45 && match.mode !== 'deathmatch') {
    return json(422, { error: 'Anti-cheat: match duration too short' });
  }
  if (match.duration_sec > 0 && match.kills / Math.max(1, match.duration_sec / 60) > 30) {
    return json(422, { error: 'Anti-cheat: kill rate implausible' });
  }
  if (match.deaths > match.kills && match.won && match.kills === 0 && match.score_home > 0) {
    return json(422, { error: 'Anti-cheat: zero-kill win' });
  }

  const { data: existing } = await admin
    .from('matches')
    .select('id')
    .eq('user_id', user.id)
    .eq('client_match_id', match.client_match_id)
    .maybeSingle();

  let matchId: string;
  if (existing?.id) {
    matchId = existing.id;
  } else {
    const { data: inserted, error: insErr } = await admin.from('matches').insert(match).select('id').single();
    if (insErr || !inserted) return json(500, { error: insErr?.message || 'Insert failed' });
    matchId = inserted.id;
  }

  await admin.from('match_players').insert({
    match_id: matchId,
    user_id: user.id,
    display_name: String(body.displayName || 'Player').slice(0, 24),
    team: 'home',
    agent: match.agent,
    kills: match.kills,
    deaths: match.deaths,
    assists: match.assists,
    headshots: match.headshots,
    damage: match.damage,
  });

  const { data: profile } = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle();
  const nextXp = Math.min(10000000, (profile?.xp || 0) + (match.won ? 120 : 60));
  const nextMatches = (profile?.matches_played || 0) + 1;
  const nextWins = (profile?.matches_won || 0) + (match.won ? 1 : 0);
  const ratingDelta = Math.round((match.won ? 25 : -12) + Math.min(15, match.kills * 1.2) + Math.min(5, match.assists * 0.5));

  if (profile) {
    await admin.from('profiles').update({
      xp: nextXp,
      level: 1 + Math.floor(nextXp / 1000),
      total_kills: Math.min(10000000, (profile.total_kills || 0) + match.kills),
      total_deaths: Math.min(10000000, (profile.total_deaths || 0) + match.deaths),
      total_assists: Math.min(10000000, (profile.total_assists || 0) + match.assists),
      matches_played: nextMatches,
      matches_won: nextWins,
    }).eq('id', user.id);
  } else {
    await admin.from('profiles').insert({
      id: user.id,
      display_name: String(body.displayName || 'Player').slice(0, 24),
      xp: nextXp,
      level: 1 + Math.floor(nextXp / 1000),
      total_kills: match.kills,
      total_deaths: match.deaths,
      total_assists: match.assists,
      matches_played: 1,
      matches_won: match.won ? 1 : 0,
    });
  }

  const { data: lb } = await admin
    .from('leaderboard')
    .select('*')
    .eq('user_id', user.id)
    .eq('mode', match.mode)
    .maybeSingle();
  const baseRating = lb?.rating ?? 1000;
  const nextRating = Math.max(0, Math.min(1000000, baseRating + ratingDelta));
  await admin.from('leaderboard').upsert({
    user_id: user.id,
    mode: match.mode,
    display_name: String(body.displayName || profile?.display_name || 'Player').slice(0, 24),
    rating: nextRating,
    matches: (lb?.matches || 0) + 1,
    wins: (lb?.wins || 0) + (match.won ? 1 : 0),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,mode' });

  return json(200, { ok: true, matchId, rating: nextRating, ratingDelta, xp: nextXp });
});
