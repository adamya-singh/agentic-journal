'use client';
import React, { useState } from 'react';
import { useMediaHub } from './context';

const NAMES: Record<string, string> = {
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  prowlarr: 'Prowlarr',
  jellyfin: 'Jellyfin',
  qbittorrent: 'qBittorrent',
  worker: 'Download worker',
  guard: 'Storage guard',
  network: 'Network',
};
const serviceName = (key: string) => NAMES[key] || key.charAt(0).toUpperCase() + key.slice(1);
const giB = (bytes: number) =>
  `${(bytes / 1024 ** 3).toLocaleString('en-US', { maximumFractionDigits: 1 })} GiB`;

/** The body of the "Downloads and services" sheet: each service and its state, and storage. */
export function ServicesSheet() {
  const { downloads, downloadsError, reload } = useMediaHub();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      await reload();
    } finally {
      setChecking(false);
    }
  };
  const services = Object.entries(downloads?.services || {});
  return (
    <>
      <div className="s8">
        <h2 className="hs">Downloads and services</h2>
        {downloads && (
          <p className="ln">
            {downloads.networkMode === 'direct' ? 'Direct internet · VPN off' : 'Proton VPN'} ·{' '}
            {downloads.ready ? 'Ready' : 'Setup or attention needed'}
          </p>
        )}
      </div>
      {!downloads ? (
        <p className="ln">
          {checking
            ? 'Checking…'
            : downloadsError
              ? `The download services could not be read: ${downloadsError}`
              : 'The download services have not answered yet.'}
        </p>
      ) : (
        <>
          <section className="s8" aria-labelledby="sv-list">
            <h3 id="sv-list" className="lb">
              Services
            </h3>
            <ul className="rows sv-rows">
              {services.map(([key, s]) => (
                <li key={key} className="row">
                  <span className={s.ok ? 'dot ok' : 'dot now'} aria-hidden="true" />
                  <span className="rw">
                    <span className="ti">{serviceName(key)}</span>
                    <span className="sub">{s.ok ? 'Ready' : s.note || 'Needs setup'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {downloads.setup.length > 0 && (
            <section className="s8" aria-labelledby="sv-setup">
              <h3 id="sv-setup" className="act">
                Setup
              </h3>
              <ul className="sv-setup">
                {downloads.setup.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="s8" aria-labelledby="sv-disk">
            <h3 id="sv-disk" className="lb">
              Storage
            </h3>
            <p className="note tn">
              {giB(downloads.storage.usedBytes)} of {giB(downloads.storage.budgetBytes)} used ·{' '}
              {giB(downloads.storage.freeBytes)} free · {giB(downloads.storage.reservedBytes)}{' '}
              reserved for downloads
            </p>
            {downloads.storage.note && <p className="note">{downloads.storage.note}</p>}
            <p className="ln">
              Original audio, English subtitles. Setup instructions: docs/media-stack.md. Downloads
              start after network routing and tested sources are connected. Unavailable titles
              remain on your wanted list.
            </p>
          </section>
        </>
      )}
      <div className="acts">
        <button type="button" className="sec" disabled={checking} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </>
  );
}
