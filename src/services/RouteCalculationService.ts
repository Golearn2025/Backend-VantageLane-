/**
 * Route Calculation Service
 * 
 * Computes real distance and duration for routes with multiple segments
 * Uses Google Maps Distance Matrix API for accurate route metrics
 * 
 * CRITICAL: This service ensures pricing is based on actual route metrics,
 * not just flat rates + stop fees
 */

import { Coordinates, TripPoint } from '../types/pricing.types';
import { RouteSegment, RoutePoint } from '../normalizers/routeNormalizer';

export interface RouteMetricsResult {
  totalDistance: number; // miles
  totalDuration: number; // minutes
  segments: SegmentMetrics[];
  source: 'google_maps' | 'mapbox' | 'haversine_fallback';
}

export interface SegmentMetrics {
  segmentIndex: number;
  distance: number; // miles
  duration: number; // minutes
  from: string; // address
  to: string; // address
}

interface SegmentLookup {
  distanceMiles: number;
  durationMinutes: number;
}

const SEGMENT_CACHE_TTL_MS = 10 * 60 * 1000;
const SEGMENT_CACHE_MAX = 500;
const DEPARTURE_BUCKET_SECONDS = 15 * 60;
const segmentCache = new Map<string, { storedAt: number; lookup: Promise<SegmentLookup> }>();

/**
 * Calculate route metrics from segments using external routing service
 */
export class RouteCalculationService {
  /**
   * Calculate total distance and duration for a route with multiple segments
   * 
   * Strategy:
   * 1. Try Google Maps Distance Matrix API (preferred)
   * 2. Fallback to Haversine formula if API unavailable
   * 3. Mark source in result for transparency
   */
  static async calculateRouteMetrics(
    segments: RouteSegment[],
    departureTime?: Date
  ): Promise<RouteMetricsResult> {
    if (segments.length === 0) {
      throw new Error('Cannot calculate metrics for empty route');
    }

    // Try Google Maps API first
    if (process.env.GOOGLE_MAPS_API_KEY) {
      try {
        return await this.calculateWithGoogleMaps(segments, departureTime);
      } catch (error) {
        console.warn('Google Maps API failed, falling back to Haversine:', error);
      }
    }

    // Fallback to Haversine formula
    return this.calculateWithHaversine(segments);
  }

  /**
   * Calculate using Google Maps Distance Matrix API
   * Provides most accurate real-world routing
   */
  private static async calculateWithGoogleMaps(
    segments: RouteSegment[],
    departureTime?: Date
  ): Promise<RouteMetricsResult> {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      throw new Error('Google Maps API key not configured');
    }

    const segmentMetrics: SegmentMetrics[] = [];
    let totalDistance = 0;
    let totalDuration = 0;

    // Calculate each segment individually for accuracy
    for (const segment of segments) {
      const origin = this.formatCoordinates(segment.from.point.coordinates);
      const destination = this.formatCoordinates(segment.to.point.coordinates);

      if (!origin || !destination) {
        throw new Error(`Missing coordinates for segment ${segment.segmentIndex}`);
      }

      // Departure time: Google needs a future or 'now' timestamp; a past departure (e.g. testing
      // with old dates) falls back to 'now'.
      const depTimestamp = departureTime ? Math.floor(departureTime.getTime() / 1000) : null;
      const nowTimestamp = Math.floor(Date.now() / 1000);
      const useTimestamp = depTimestamp && depTimestamp > nowTimestamp ? depTimestamp : nowTimestamp;

      const { distanceMiles, durationMinutes } = await this.lookupSegment(
        origin,
        destination,
        useTimestamp,
        apiKey,
        segment.segmentIndex
      );

      segmentMetrics.push({
        segmentIndex: segment.segmentIndex,
        distance: distanceMiles,
        duration: durationMinutes,
        from: segment.from.point.address,
        to: segment.to.point.address,
      });

      totalDistance += distanceMiles;
      totalDuration += durationMinutes;
    }

    return {
      totalDistance: Math.round(totalDistance * 10) / 10, // Round to 1 decimal
      totalDuration: Math.round(totalDuration),
      segments: segmentMetrics,
      source: 'google_maps',
    };
  }

  /**
   * One Google Distance Matrix lookup for a segment, shared and remembered for a few minutes.
   *
   * A price preview prices every vehicle category in parallel and each one needs the same route,
   * so without this every preview made one Google call per category. Callers that ask for the same
   * origin, destination and 15-minute departure window at the same time share one in-flight call,
   * and the answer is kept for SEGMENT_CACHE_TTL_MS. Failures are never kept.
   */
  private static lookupSegment(
    origin: string,
    destination: string,
    departureTimestamp: number,
    apiKey: string,
    segmentIndex: number
  ): Promise<SegmentLookup> {
    const key = `${origin}|${destination}|${Math.floor(departureTimestamp / DEPARTURE_BUCKET_SECONDS)}`;
    const now = Date.now();
    const hit = segmentCache.get(key);
    if (hit && now - hit.storedAt < SEGMENT_CACHE_TTL_MS) return hit.lookup;

    if (segmentCache.size >= SEGMENT_CACHE_MAX) {
      for (const [oldKey, entry] of segmentCache) {
        if (now - entry.storedAt >= SEGMENT_CACHE_TTL_MS) segmentCache.delete(oldKey);
      }
      if (segmentCache.size >= SEGMENT_CACHE_MAX) {
        const oldest = segmentCache.keys().next().value;
        if (oldest !== undefined) segmentCache.delete(oldest);
      }
    }

    const lookup = this.fetchSegment(origin, destination, departureTimestamp, apiKey, segmentIndex);
    segmentCache.set(key, { storedAt: now, lookup });
    lookup.catch(() => {
      if (segmentCache.get(key)?.lookup === lookup) segmentCache.delete(key);
    });
    return lookup;
  }

  private static async fetchSegment(
    origin: string,
    destination: string,
    departureTimestamp: number,
    apiKey: string,
    segmentIndex: number
  ): Promise<SegmentLookup> {
    const url = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');
    url.searchParams.append('origins', origin);
    url.searchParams.append('destinations', destination);
    url.searchParams.append('mode', 'driving');
    url.searchParams.append('units', 'imperial'); // miles
    // Traffic-aware duration prediction.
    url.searchParams.append('departure_time', String(departureTimestamp));
    url.searchParams.append('traffic_model', 'best_guess');
    url.searchParams.append('key', apiKey);

    const response = await fetch(url.toString());
    const data = await response.json();

    if (data.status !== 'OK') {
      throw new Error(`Google Maps API error: ${data.status}`);
    }

    const element = data.rows[0]?.elements[0];
    if (!element || element.status !== 'OK') {
      throw new Error(`No route found for segment ${segmentIndex}`);
    }

    // Use duration_in_traffic when available (requires departure_time), otherwise standard duration
    const durationSeconds = element.duration_in_traffic?.value ?? element.duration.value;
    return {
      distanceMiles: element.distance.value / 1609.34, // meters to miles
      durationMinutes: durationSeconds / 60, // seconds to minutes
    };
  }

  /**
   * Calculate using Haversine formula (fallback)
   * Less accurate but doesn't require external API
   */
  private static calculateWithHaversine(
    segments: RouteSegment[]
  ): RouteMetricsResult {
    const segmentMetrics: SegmentMetrics[] = [];
    let totalDistance = 0;

    for (const segment of segments) {
      const from = segment.from.point.coordinates;
      const to = segment.to.point.coordinates;

      if (!from || !to) {
        throw new Error(`Missing coordinates for segment ${segment.segmentIndex}`);
      }

      const distance = this.haversineDistance(from, to);

      segmentMetrics.push({
        segmentIndex: segment.segmentIndex,
        distance,
        duration: this.estimateDuration(distance), // Estimate based on distance
        from: segment.from.point.address,
        to: segment.to.point.address,
      });

      totalDistance += distance;
    }

    const totalDuration = this.estimateDuration(totalDistance);

    return {
      totalDistance: Math.round(totalDistance * 10) / 10,
      totalDuration: Math.round(totalDuration),
      segments: segmentMetrics,
      source: 'haversine_fallback',
    };
  }

  /**
   * Calculate distance between two coordinates using Haversine formula
   * Returns distance in miles
   */
  private static haversineDistance(
    coord1: Coordinates,
    coord2: Coordinates
  ): number {
    const R = 3959; // Earth's radius in miles
    const dLat = this.toRadians(coord2.lat - coord1.lat);
    const dLng = this.toRadians(coord2.lng - coord1.lng);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRadians(coord1.lat)) *
      Math.cos(this.toRadians(coord2.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Estimate duration based on distance
   * Assumes average speed of 30 mph in urban areas
   */
  private static estimateDuration(distanceMiles: number): number {
    const averageSpeedMph = 30;
    return (distanceMiles / averageSpeedMph) * 60; // Convert hours to minutes
  }

  /**
   * Convert degrees to radians
   */
  private static toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }

  /**
   * Format coordinates for Google Maps API
   */
  private static formatCoordinates(coords: Coordinates | null | undefined): string | null {
    if (!coords || coords.lat == null || coords.lng == null) {
      return null;
    }
    return `${coords.lat},${coords.lng}`;
  }

  /**
   * Calculate direct route metrics (pickup → dropoff, ignoring stops)
   * Used for dual quote stop pricing logic to compare against full route
   * 
   * @param pickup - Starting point
   * @param dropoff - Ending point
   * @returns RouteMetricsResult with direct route distance and duration
   */
  static async calculateDirectRoute(
    pickup: TripPoint,
    dropoff: TripPoint,
    departureTime?: Date
  ): Promise<RouteMetricsResult> {
    const directSegment: RouteSegment = {
      segmentIndex: 0,
      from: { point: pickup, index: 0, type: 'pickup' },
      to: { point: dropoff, index: 1, type: 'dropoff' }
    };

    return await this.calculateRouteMetrics([directSegment], departureTime);
  }

  /**
   * Calculate detour metrics by comparing direct vs full route
   * 
   * @param directMetrics - Metrics for direct route (pickup → dropoff)
   * @param fullMetrics - Metrics for full route (with stops)
   * @returns Detour distance and duration (full - direct)
   */
  static calculateDetourMetrics(
    directMetrics: RouteMetricsResult,
    fullMetrics: RouteMetricsResult
  ): {
    detourDistance: number;
    detourDuration: number;
  } {
    return {
      detourDistance: Math.max(0, fullMetrics.totalDistance - directMetrics.totalDistance),
      detourDuration: Math.max(0, fullMetrics.totalDuration - directMetrics.totalDuration)
    };
  }
}
