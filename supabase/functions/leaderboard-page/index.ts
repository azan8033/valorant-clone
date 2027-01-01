// Supabase Edge Function: leaderboard-page
// Read-only paginated leaderboard query: GET ?mode=unrated&limit=25&offset=0
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return json(405, { error: 'Method not allowed' });

  const url = new URL(req.url);
  const mode = (url.searchParams.get('mode') || 'unrated').slice(0, 32);
  const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit') || '25', 10) || 25));
  const offset = Math.max(0, Math.min(100000, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0));

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data, error, count } = await admin
    .from('leaderboard')
    .select('user_id, mode, display_name, rating, matches, wins, updated_at', { count: 'exact' })
    .eq('mode', mode)
    .order('rating', { ascending: false })
    .order('wins', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) return json(500, { error: error.message });

  const entries = (data || []).map((row, idx) => ({
    rank: offset + idx + 1,
    userId: row.user_id,
    displayName: row.display_name,
    rating: row.rating,
    matches: row.matches,
    wins: row.wins,
    winRate: row.matches ? Math.round((row.wins / row.matches) * 100) : 0,
    updatedAt: row.updated_at,
  }));

  return json(200, { ok: true, mode, limit, offset, total: count ?? entries.length, entries });
});
