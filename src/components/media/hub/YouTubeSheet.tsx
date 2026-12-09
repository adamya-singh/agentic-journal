'use client';
import React from 'react';
import { YouTubeIntake } from '@/components/media/YouTubeIntake';
import { useMediaHub } from './context';

/** The body of the "YouTube history" sheet: the existing keep-or-skip intake, unchanged. */
export function YouTubeSheet() {
  const { youtubeSyncing, reload, syncYouTube } = useMediaHub();
  return (
    <>
      <h2 className="hs">YouTube history</h2>
      <div className="yt-host">
        <YouTubeIntake
          syncing={youtubeSyncing}
          onLibraryChanged={() => void reload()}
          onSync={() => void syncYouTube()}
        />
      </div>
    </>
  );
}
