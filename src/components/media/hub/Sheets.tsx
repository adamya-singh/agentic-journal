'use client';
import React from 'react';
import { useMediaHub } from './context';
import { FilesSheet } from './FilesSheet';
import { ServicesSheet } from './ServicesSheet';
import { Sheet } from './Sheet';
import { TasteSheet } from './TasteSheet';
import { SHEET_LABEL, type OpenSheet } from './types';
import { YouTubeSheet } from './YouTubeSheet';

const BODY: Record<OpenSheet['name'], { Body: () => React.ReactNode; size?: 'wide' }> = {
  youtube: { Body: YouTubeSheet, size: 'wide' },
  taste: { Body: TasteSheet, size: 'wide' },
  services: { Body: ServicesSheet },
  files: { Body: FilesSheet },
};

/** Renders the open sheet by name (the ranker is mounted by the shell, not here). */
export function Sheets() {
  const { sheet, closeSheet } = useMediaHub();
  if (!sheet) return null;
  const { Body, size } = BODY[sheet.name];
  return (
    <Sheet open label={SHEET_LABEL[sheet.name]} onClose={closeSheet} size={size}>
      <Body />
    </Sheet>
  );
}
