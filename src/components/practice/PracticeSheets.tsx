'use client';

// The daily practice inside a daily task's workspace, for either track (LeetCode, TensorTonic): two sheets (Today,
// and the skill map) and the hook that loads what both show. Everything that differs between the tracks is read
// from the view's `track`. Mount PRACTICE_CSS beside EXPERIMENTS_CSS, whose .xw/.xo classes they use.
export { usePractice, type PracticeHandle } from './usePractice';
export { TodaySheet, type TodaySheetProps } from './TodaySheet';
export { SkillMapSheet } from './SkillMapSheet';
export { PRACTICE_CSS } from './practice-css';
