import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Site } from '../types/contract';
import { DetailsTab } from '../features/inspector/DetailsTab';
import { VerifiedBadge } from '../components/ui/Badges';

const unverifiedAreaSite: Site = {
  id: 'neelum-valley-ruby',
  name: 'Neelum Valley Ruby Occurrence',
  commodity: 'ruby',
  commodity_group: 'gemstone',
  deposit_type: null,
  status: null,
  province: 'Azad Kashmir',
  district: null,
  lat: 34.598,
  lon: 73.908,
  location_precision: 'area',
  tier: 3,
  verified: false,
  data_origin: 'usgs',
  summary: null,
  source_name: 'USGS Southwest Asia Geodatabase',
  source_url: 'https://mrdata.usgs.gov/',
  analyses_available: false,
};

describe('Trust signals & null-safety in DetailsTab', () => {
  it('shows Unverified badge when verified is false and Approximate location notice when precision is area', () => {
    render(
      <div>
        <VerifiedBadge verified={unverifiedAreaSite.verified} />
        <DetailsTab site={unverifiedAreaSite} />
      </div>,
    );

    expect(screen.getByTestId('unverified-badge')).toHaveTextContent(/unverified/i);
    expect(screen.getByTestId('approximate-location-notice')).toHaveTextContent(
      /approximate location/i,
    );
    expect(screen.getByText('Not specified')).toBeInTheDocument();
    const link = screen.getByTestId('site-source-link');
    expect(link).toHaveAttribute('href', 'https://mrdata.usgs.gov/');
    expect(document.body.textContent).not.toContain('null');
  });

  it('shows "Location not available" when lat and lon are null (PK003 / PK005)', () => {
    render(
      <DetailsTab
        site={{
          ...unverifiedAreaSite,
          id: 'PK003',
          name: 'Nokkundi',
          lat: null,
          lon: null,
        }}
      />,
    );

    expect(screen.getByTestId('location-not-available')).toHaveTextContent(
      'Location not available',
    );
  });
});
