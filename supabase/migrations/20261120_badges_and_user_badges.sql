-- Add to existing profiles / trips schema
create table if not exists badges (
  id uuid primary key default gen_random_uuid(),
  code text unique not null, -- first_trip, mountain_lover, 10k_km, 5_countries
  title text not null,
  icon text not null, -- 🏔️ ✈️
  description text,
  threshold_type text, -- trips_completed, total_km, countries
  threshold_value int
);

create table if not exists user_badges (
  user_id uuid references profiles(id) on delete cascade,
  badge_id uuid references badges(id) on delete cascade,
  earned_at timestamptz default now(),
  primary key (user_id, badge_id)
);

-- Seed badges
insert into badges (code, title, icon, description, threshold_type, threshold_value) values
('first_trip','First Journey','🌍','Completed your first trip','trips_completed',1),
('explorer_5','Explorer','🧭','Visited 5 cities','cities',5),
('mountain_lover','Mountain Lover','🏔️','3 mountain trips','mountain_trips',3),
('km_10000','10K Traveller','🛣️','Travelled 10,000 km','total_km',10000),
('globe_5','Globe Trotter','✈️','Visited 5 countries','countries',5),
('temple_seeker','Temple Seeker','🛕','Visited 5 temples','temple_trips',5),
('city_nomad_25','City Nomad','🌆','Visited 25 cities','cities',25),
('summit_master_10','Peak Conqueror','⛰️','10 mountain trips','mountain_trips',10),
('sacred_pilgrim_15','Sacred Pilgrim','🕉️','Visited 15 temples','temple_trips',15),
('km_50000','50K Legend','🚀','Travelled 50,000 km','total_km',50000),
('world_tour_20','World Tour Pro','🗺️','Visited 20 countries','countries',20),
('grand_voyager_25','Grand Voyager','👑','Completed 25 trips','trips_completed',25)
on conflict (code) do nothing;

-- Enable RLS
alter table badges enable row level security;
alter table user_badges enable row level security;
create policy "badges public read" on badges for select using (true);
create policy "user_badges owner" on user_badges for all using (auth.uid() = user_id);
