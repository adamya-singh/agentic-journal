'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { AppHeader } from '@/components/AppHeader';

// A card's workspace is Sunrise's, which is only ever built in the browser.
const LearnPage = dynamic(() => import('@/components/learn/LearnPage').then((m) => m.LearnPage), { ssr: false });

export default function LearnRoute() {
  return (
    <>
      <AppHeader title="Learn" subtitle="Anything you want to learn, as a map and questions to practise" />
      <main>
        <LearnPage />
      </main>
    </>
  );
}
