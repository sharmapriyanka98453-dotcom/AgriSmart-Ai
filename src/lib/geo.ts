export interface LatLng {
  lat: number;
  lng: number;
}

export interface GeoPlace {
  name: string;
  lat: number;
  lng: number;
}

export interface NearbyPlace {
  name: string;
  kind: 'police' | 'hospital' | 'pharmacy' | 'metro' | 'bus' | 'fuel' | 'other';
  lat: number;
  lng: number;
}

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/geo-proxy`;

function headers(): HeadersInit {
  return {
    Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
  };
}

export async function getPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Location is not supported on this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED)
          reject(new Error('Location permission denied. Enable it in your browser settings to use this feature.'));
        else if (err.code === err.TIMEOUT)
          reject(new Error('Getting your location timed out. Try again outdoors or near a window.'));
        else reject(new Error('Could not get your location. Please try again.'));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

export async function geocodePlace(place: string): Promise<GeoPlace> {
  const res = await fetch(`${FN_URL}?mode=geocode&place=${encodeURIComponent(place)}`, { headers: headers() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Search failed (${res.status})`);
  if (typeof body.lat !== 'number' || typeof body.lng !== 'number') {
    throw new Error('Location service returned an unexpected response.');
  }
  return body as GeoPlace;
}

export async function fetchNearbyHelp(lat: number, lng: number): Promise<NearbyPlace[]> {
  const res = await fetch(`${FN_URL}?mode=nearby&lat=${lat}&lng=${lng}`, { headers: headers() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Nearby search failed (${res.status})`);
  if (!Array.isArray(body.places)) throw new Error('Nearby service returned an unexpected response.');
  return body.places as NearbyPlace[];
}

export function mapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

export function osmLink(lat: number, lng: number, zoom = 16): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
}
