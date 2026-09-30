import type { BookingConfigMaps } from './types';

export function buildMapsSection(): BookingConfigMaps {
  return {
    provider: 'client_google_maps',
    note:
      'Distance and duration are computed in the client (Google Directions), then sent on POST /integrations/v1/quotes. VL does not expose a Places API.',
    quoteFields: ['distance', 'duration'],
  };
}
