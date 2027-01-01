-- Seed achievements catalog (idempotent).
insert into public.achievements (id, title, description, points, requirement)
values
  ('first-blood', 'First Blood', 'Win your first match.', 10, '{"type":"wins","gte":1}'),
  ('veteran', 'Veteran', 'Play 10 matches.', 25, '{"type":"matches","gte":10}'),
  ('headhunter', 'Headhunter', 'Record 50 headshots.', 30, '{"type":"headshots","gte":50}'),
  ('deadeye', 'Deadeye', 'Record 250 headshots.', 60, '{"type":"headshots","gte":250}'),
  ('spike-planter', 'Spike Planter', 'Plant the Spike 10 times.', 20, '{"type":"plants","gte":10}'),
  ('defuser', 'Defuser', 'Defuse the Spike 5 times.', 25, '{"type":"defuses","gte":5}'),
  ('ace', 'Ace', 'Get 5 kills in a single match.', 40, '{"type":"match_kills","gte":5}'),
  ('clean-sweep', 'Clean Sweep', 'Win 13-0.', 50, '{"type":"shutout","gte":1}')
on conflict (id) do update
set title = excluded.title,
    description = excluded.description,
    points = excluded.points,
    requirement = excluded.requirement;
