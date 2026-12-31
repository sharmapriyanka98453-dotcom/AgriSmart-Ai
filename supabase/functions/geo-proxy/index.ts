// Geo proxy: geocoding (Nominatim) and nearby help search (Overpass).
// Keeps provider details server-side; no API keys needed for either service,
// but polite usage requires a descriptive User-Agent, which belongs here.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const UA = 'SHEildAI/1.0 (safety education demo app)';

async function geocode(place: string) {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' } },
  );
  if (!res.ok) throw new Error(`Geocoding failed (${res.status})`);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return {
    name: String(rows[0].display_name ?? place),
    lat: parseFloat(rows[0].lat),
    lng: parseFloat(rows[0].lon),
  };
}

interface OverpassEl {
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

async function nearbyHelp(lat: number, lng: number) {
  const q = `[out:json][timeout:15];
    (
      node["amenity"="police"](around:3000,${lat},${lng});
      node["amenity"="hospital"](around:3000,${lat},${lng});
      node["amenity"="pharmacy"](around:3000,${lat},${lng});
      node["railway"="station"](around:3000,${lat},${lng});
      node["highway"="bus_station"](around:3000,${lat},${lng});
      node["amenity"="fuel"](around:3000,${lat},${lng});
      way["amenity"="police"](around:3000,${lat},${lng});
      way["amenity"="hospital"](around:3000,${lat},${lng});
    );
    out center 40;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'User-Agent': UA },
    body: q,
  });
  if (!res.ok) throw new Error(`Nearby search failed (${res.status})`);
  const data = await res.json();
  const els: (OverpassEl & { center?: { lat: number; lon: number } })[] = data?.elements ?? [];
  return els
    .map((el) => {
      const lat2 = el.lat ?? el.center?.lat;
      const lng2 = el.lon ?? el.center?.lon;
      const tags = el.tags ?? {};
      let kind = 'other';
      if (tags.amenity === 'police') kind = 'police';
      else if (tags.amenity === 'hospital') kind = 'hospital';
      else if (tags.amenity === 'pharmacy') kind = 'pharmacy';
      else if (tags.railway === 'station') kind = 'metro';
      else if (tags.highway === 'bus_station') kind = 'bus';
      else if (tags.amenity === 'fuel') kind = 'fuel';
      const name = tags.name ?? tags['name:en'] ?? (kind.charAt(0).toUpperCase() + kind.slice(1));
      return { name, kind, lat: lat2, lng: lng2 };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .slice(0, 30);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  try {
    const url = new URL(req.url);
    const mode = url.searchParams.get('mode');

    if (mode === 'geocode') {
      const place = url.searchParams.get('place') ?? '';
      if (place.trim().length < 2) return json({ error: 'Provide ?place= with at least 2 characters.' }, 400);
      const result = await geocode(place.trim());
      if (!result) return json({ error: `No place found for "${place}".` }, 404);
      return json(result);
    }

    if (mode === 'nearby') {
      const lat = parseFloat(url.searchParams.get('lat') ?? '');
      const lng = parseFloat(url.searchParams.get('lng') ?? '');
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return json({ error: 'Provide numeric ?lat= and ?lng=.' }, 400);
      }
      const places = await nearbyHelp(lat, lng);
      return json({ places });
    }

    return json({ error: 'Unknown mode. Use ?mode=geocode or ?mode=nearby.' }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected error' }, 502);
  }
});
