'use client';
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppHeader } from '@/components/AppHeader';
import { Ranker } from '@/components/media/Ranker';
import { missionSerif } from '@/components/mission/fonts';
import { CloseIcon } from './CloseIcon';
import { MediaHubProvider, useMediaHub } from './context';
import { MEDIA_CSS } from './css';
import { FindAdd } from './FindAdd';
import { HubToast } from './HubToast';
import { LibraryLine, LibraryTab } from './LibraryTab';
import { NeedsYou } from './NeedsYou';
import { PretrainLine, PretrainTab } from './PretrainTab';
import { Sheets } from './Sheets';
import { SidePanel } from './SidePanel';
import { TitlePanel } from './TitlePanel';
import { TunedPanel } from './TunedPanel';
import { HUB_TABS, TAB_LABEL, type HubTab } from './types';
import { UnwindLine, UnwindTab } from './UnwindTab';

const PARTS: Record<HubTab, { Body: () => React.ReactNode; Line: () => React.ReactNode }> = {
  pretrain: { Body: PretrainTab, Line: PretrainLine },
  unwind: { Body: UnwindTab, Line: UnwindLine },
  library: { Body: LibraryTab, Line: LibraryLine },
};

/** /media: one page whose title is a switch (Pretrain · Unwind · Library). */
export function MediaHub() {
  return (
    <MediaHubProvider>
      <Shell />
    </MediaHubProvider>
  );
}

function Shell() {
  const hub = useMediaHub();
  const { tab, setTab, ready, error, dismissError, panel, closePanel, titleOf } = hub;
  const { data, ranker, openRanker, closeRanker, reload, api, replaceData } = hub;
  const tabRefs = useRef<Partial<Record<HubTab, HTMLButtonElement | null>>>({});
  // The Ranker (a Tailwind dialog) mounts here: `dark` gives it its dark look in both site
  // themes, and the layer stacks above the side panel and the sheets (it opens from both).
  const [rankerLayer, setRankerLayer] = useState<HTMLDivElement | null>(null);
  const { Body, Line } = PARTS[tab];

  // Arrow keys move along the switch (WAI-ARIA tabs, automatic activation).
  const onSwitchKey = (e: React.KeyboardEvent) => {
    const i = HUB_TABS.indexOf(tab);
    const to =
      e.key === 'ArrowRight'
        ? HUB_TABS[(i + 1) % HUB_TABS.length]
        : e.key === 'ArrowLeft'
          ? HUB_TABS[(i + HUB_TABS.length - 1) % HUB_TABS.length]
          : e.key === 'Home'
            ? HUB_TABS[0]
            : e.key === 'End'
              ? HUB_TABS[HUB_TABS.length - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to);
    tabRefs.current[to]?.focus();
  };

  const panelLabel =
    panel?.kind === 'title' ? titleOf(panel.id)?.title || 'Title' : 'How it is tuned';

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <AppHeader title="Media" />
      <style>{MEDIA_CSS}</style>
      <div className="mx-auto max-w-[1480px] px-3 py-4 sm:px-4 sm:py-6">
        <div className={`md dark ${missionSerif.variable}`}>
          <div className="md-col">
            <header className="s8">
              <div className="hrow">
                <div style={{ minWidth: 0 }}>
                  <h1 className="vh">Media</h1>
                  <div role="tablist" aria-label="Media" className="sws" onKeyDown={onSwitchKey}>
                    {HUB_TABS.map((t) => (
                      <button
                        key={t}
                        ref={(el) => {
                          tabRefs.current[t] = el;
                        }}
                        type="button"
                        role="tab"
                        id={`md-tab-${t}`}
                        aria-controls="md-tabpanel"
                        aria-selected={tab === t}
                        tabIndex={tab === t ? 0 : -1}
                        className="sw"
                        onClick={() => setTab(t)}
                      >
                        {TAB_LABEL[t]}
                      </button>
                    ))}
                  </div>
                </div>
                <FindAdd />
              </div>
              {ready && <Line />}
              {error && (
                <p className="oops" role="alert">
                  <span>{error}</span>
                  <button
                    type="button"
                    className="tx"
                    aria-label="Dismiss error"
                    onClick={dismissError}
                  >
                    <CloseIcon />
                  </button>
                </p>
              )}
            </header>
            <div role="tabpanel" id="md-tabpanel" aria-labelledby={`md-tab-${tab}`} className="s56">
              {ready && <Body />}
            </div>
            <NeedsYou />
          </div>
        </div>
      </div>
      <SidePanel open={!!panel} label={panelLabel} onClose={closePanel}>
        {panel?.kind === 'title' ? <TitlePanel id={panel.id} /> : panel ? <TunedPanel /> : null}
      </SidePanel>
      <Sheets />
      {ready &&
        createPortal(
          <div ref={setRankerLayer} className="dark" style={{ position: 'relative', zIndex: 60 }} />,
          document.body,
        )}
      {data && rankerLayer && (
        <Ranker
          container={rankerLayer}
          open={ranker.open}
          onOpenChange={(open) => {
            if (open) return openRanker(ranker.focusId);
            closeRanker();
            void reload();
          }}
          data={data}
          focusId={ranker.focusId}
          api={api}
          onSaved={replaceData}
        />
      )}
      <HubToast />
    </div>
  );
}
