import { Barlow, Barlow_Condensed } from 'next/font/google';

// The clock stories' broadcast type (src/components/clock/StoryBroadcast.tsx). next/font fetches the files at build
// time and serves them from the Journal; nothing is loaded from Google when the clock opens. Not preloaded: only the
// phone clock with stories on it uses them. The clock digits keep the app's mono (Geist Mono).
export const barlow = Barlow({ weight: ['400', '500'], subsets: ['latin'], variable: '--font-barlow', display: 'swap', preload: false });
export const barlowCondensed = Barlow_Condensed({
  weight: ['600', '700'],
  subsets: ['latin'],
  variable: '--font-barlow-condensed',
  display: 'swap',
  preload: false,
});
