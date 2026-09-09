/**
 * UK airport detection for fee application.
 * Prefer lat/lng geofence (website Places often omit "Heathrow"/"TW6" in the label).
 * Fall back to address keywords and optional TripPointInput.type === 'airport'.
 */

import { Coordinates, TripPointInput } from '../types/pricing.types';

type AirportDef = {
  code: string;
  lat: number;
  lng: number;
  /** Radius covering terminals + immediate approach roads */
  radiusKm: number;
  patterns: string[];
};

/** Centres approximate terminal clusters; radius tuned to avoid nearby towns. */
const UK_AIRPORTS: AirportDef[] = [
  {
    code: 'LHR',
    lat: 51.47,
    lng: -0.4543,
    radiusKm: 4.5,
    patterns: [
      'heathrow',
      'lhr',
      'tw6',
      'wallis road',
      'northern perimeter',
      'inner ring east',
      'heathrow terminal',
      'terminal 5, wallis',
      'longford, hounslow',
    ],
  },
  {
    code: 'LGW',
    lat: 51.1537,
    lng: -0.1821,
    radiusKm: 3.5,
    patterns: ['gatwick', 'lgw', 'rh6', 'gatwick airport', 'gatwick south', 'gatwick north'],
  },
  {
    code: 'STN',
    lat: 51.886,
    lng: 0.2389,
    radiusKm: 3.5,
    patterns: ['stansted', 'stn', 'cm24'],
  },
  {
    code: 'LTN',
    lat: 51.8747,
    lng: -0.3683,
    radiusKm: 3.0,
    patterns: ['luton airport', 'ltn', 'lu2 9'],
  },
  {
    code: 'LCY',
    lat: 51.5053,
    lng: 0.0553,
    radiusKm: 2.0,
    patterns: ['london city airport', 'london city', 'lcy', 'e16 2'],
  },
];

function normalizeCoordinates(raw: TripPointInput['coordinates']): Coordinates | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const [a, b] = raw;
    if (a == null || b == null || Number.isNaN(a) || Number.isNaN(b)) return null;
    // Frontend may send [lat, lng] or [lng, lat]; UK lng is negative / near 0, lat ~51
    if (a >= -10 && a <= 10 && Math.abs(b) > 40) {
      return { lng: a, lat: b };
    }
    if (b >= -10 && b <= 10 && Math.abs(a) > 40) {
      return { lng: b, lat: a };
    }
    return { lat: a, lng: b };
  }
  const lat = raw.lat;
  const lng = raw.lng;
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return null;
  // Ignore placeholder [0,0] from incomplete autocomplete
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function detectAirportByAddress(address: string): string | null {
  if (!address) return null;
  const addressLower = address.toLowerCase();

  for (const airport of UK_AIRPORTS) {
    if (airport.patterns.some((pattern) => addressLower.includes(pattern))) {
      return airport.code;
    }
  }
  return null;
}

export function detectAirportByCoords(point: Coordinates): string | null {
  let best: { code: string; dist: number } | null = null;

  for (const airport of UK_AIRPORTS) {
    const dist = haversineKm(point, { lat: airport.lat, lng: airport.lng });
    if (dist <= airport.radiusKm && (!best || dist < best.dist)) {
      best = { code: airport.code, dist };
    }
  }

  return best?.code ?? null;
}

/**
 * Resolve IATA code for a pickup/dropoff point.
 * Order: address keywords → coordinates geofence.
 */
export function detectAirportFromPoint(
  point: string | TripPointInput | undefined
): string | null {
  if (!point) return null;

  const address = typeof point === 'string' ? point : point.address || '';
  const byAddress = detectAirportByAddress(address);
  if (byAddress) return byAddress;

  if (typeof point !== 'string') {
    const coords = normalizeCoordinates(point.coordinates);
    if (coords) {
      const byCoords = detectAirportByCoords(coords);
      if (byCoords) return byCoords;
    }
  }

  return null;
}
