import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { TripLocation } from '../components/TravelGlobe';

export function useTravelGlobeData(userId: string) {
  const [locations, setLocations] = useState<TripLocation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId || !supabase) {
      setLoading(false);
      return;
    }
    (async () => {
      setLoading(true);
      // Verify actual schema - adjust table names to your project
      const { data, error } = await supabase
        .from('trip_locations')
        .select(`
          id, lat, lng, name, country_code, visited, planned, order_index, trip_id,
          trips!inner(user_id, status)
        `)
        .eq('trips.user_id', userId)
        .eq('trips.status', 'completed'); // RLS respects auth

      if (!error && data) {
        // Validate coordinates
        const valid = (data as any[]).filter(
          (l: any) =>
            typeof l.lat === 'number' &&
            typeof l.lng === 'number' &&
            Math.abs(l.lat) <= 90 &&
            Math.abs(l.lng) <= 180
        ) as TripLocation[];
        setLocations(valid);
      }
      setLoading(false);
    })();
  }, [userId]);

  return { locations, loading };
}
