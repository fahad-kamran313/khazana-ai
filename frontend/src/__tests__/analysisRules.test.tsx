import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SCREENING_DISCLAIMER, type Site } from '../types/contract';
import { AnalysisTab } from '../features/inspector/AnalysisTab';
import { ChatTab } from '../features/chat/ChatTab';
import { useAppStore } from '../store/useAppStore';

const tier1NoAnalysisSite: Site = {
  id: 'tier1-no-analysis',
  name: 'Tier 1 Without Analyses',
  commodity: 'copper_gold',
  commodity_group: 'metal',
  deposit_type: 'Porphyry',
  status: 'exploration',
  province: 'Balochistan',
  district: 'Chagai',
  lat: 29.1,
  lon: 62.1,
  location_precision: 'exact',
  tier: 1,
  verified: true,
  data_origin: 'curated',
  summary: 'Curated site without pre-run satellite analyses.',
  source_name: 'USGS',
  source_url: 'https://usgs.gov/',
  analyses_available: false,
};

const tier3WithAnalysisSite: Site = {
  ...tier1NoAnalysisSite,
  id: 'tier3-with-analysis',
  name: 'Tier 3 With Analyses',
  tier: 3,
  analyses_available: true,
};

describe('Analysis and chat rules', () => {
  beforeEach(() => {
    useAppStore.setState({ dataMode: 'live', selectedLocalityId: null, radiusKm: 10 });
  });

  it('offline mode hides the Run button when no pre-computed analyses exist, even on Tier 1', () => {
    useAppStore.setState({ dataMode: 'offline' });
    render(
      <AnalysisTab
        site={tier1NoAnalysisSite}
        unmappedPoint={null}
        cachedAnalyses={[]}
        activeResult={null}
        isLoadingCached={false}
        isRunning={false}
        error={null}
        onRunAnalysis={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('run-analysis-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('analysis-unavailable-notice')).toHaveTextContent(
      /satellite analysis not available for this site/i,
    );
    expect(screen.getByTestId('screening-disclaimer')).toHaveTextContent(SCREENING_DISCLAIMER);
  });

  it('live mode shows the Run button for any site with coordinates, even without cached analyses', () => {
    render(
      <AnalysisTab
        site={tier1NoAnalysisSite}
        unmappedPoint={null}
        cachedAnalyses={[]}
        activeResult={null}
        isLoadingCached={false}
        isRunning={false}
        error={null}
        onRunAnalysis={vi.fn()}
      />,
    );
    expect(screen.getByTestId('run-analysis-button')).toBeEnabled();
    expect(screen.queryByTestId('analysis-unavailable-notice')).not.toBeInTheDocument();
  });

  it('live mode hides the Run button for a site without coordinates until a locality is chosen', () => {
    const { rerender } = render(
      <AnalysisTab
        site={{ ...tier1NoAnalysisSite, lat: null, lon: null }}
        unmappedPoint={null}
        localities={[
          { id: 'L1', site_id: tier1NoAnalysisSite.id, name: 'Sola', massif: null, locality_type: null, lat: 30.7, lon: 67.8, location_precision: 'area', geological_summary: null, source_name: null, source_url: null, confidence: null, limitations: null },
        ]}
        cachedAnalyses={[]}
        activeResult={null}
        isLoadingCached={false}
        isRunning={false}
        error={null}
        onRunAnalysis={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('run-analysis-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('analysis-target')).toBeInTheDocument();

    useAppStore.setState({ selectedLocalityId: 'L1' });
    rerender(
      <AnalysisTab
        site={{ ...tier1NoAnalysisSite, lat: null, lon: null }}
        unmappedPoint={null}
        localities={[
          { id: 'L1', site_id: tier1NoAnalysisSite.id, name: 'Sola', massif: null, locality_type: null, lat: 30.7, lon: 67.8, location_precision: 'area', geological_summary: null, source_name: null, source_url: null, confidence: null, limitations: null },
        ]}
        cachedAnalyses={[]}
        activeResult={null}
        isLoadingCached={false}
        isRunning={false}
        error={null}
        onRunAnalysis={vi.fn()}
      />,
    );
    expect(screen.getByTestId('run-analysis-button')).toBeEnabled();
  });

  it('shows the Run button with the default 10 km radius for a Tier 3 site with cached analyses', () => {
    render(
      <AnalysisTab
        site={tier3WithAnalysisSite}
        unmappedPoint={null}
        cachedAnalyses={[]}
        activeResult={null}
        isLoadingCached={false}
        isRunning={false}
        error={null}
        onRunAnalysis={vi.fn()}
      />,
    );

    const runBtn = screen.getByTestId('run-analysis-button');
    expect(runBtn).toBeEnabled();
    expect(runBtn).toHaveTextContent(/10 km/i);
    expect(screen.getByTestId('radius-5')).toBeInTheDocument();
    expect(screen.getByTestId('radius-10')).toBeInTheDocument();
    expect(screen.getByTestId('radius-25')).toBeInTheDocument();
  });

  it('shows the live-connection notice in offline mode and never hardcodes a model name', () => {
    useAppStore.setState({ dataMode: 'offline' });
    render(
      <ChatTab
        site={tier3WithAnalysisSite}
        isSending={false}
        error={null}
        onSendMessage={vi.fn()}
        onActivateOverlay={vi.fn()}
      />,
    );

    expect(screen.getByTestId('offline-chat-notice')).toHaveTextContent(
      /AI geologist requires a live connection/i,
    );
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/claude|gemini|gpt-4/i);
  });
});
