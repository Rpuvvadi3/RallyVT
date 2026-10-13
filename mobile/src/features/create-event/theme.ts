// Design tokens for Event Creation, from the Stitch DESIGN.md. Maroon/orange/text base colors live in the shared
// constants/colors.ts (imported, never edited); this file only adds the extra Stitch surface tones used on this screen.

export const ui = {
  surface: '#F9F9FF',
  surfaceLow: '#F0F3FF',
  surfaceMuted: '#F8F9FA',
  surfaceSubtle: '#F1F3F5',
  surfaceHigh: '#DEE8FF',
  border: '#E9ECEF',
  text: '#1E293B',
  textMuted: '#475569',
  primaryFixed: '#ffd9df',
  secondaryFixed: '#ffdbc8',
  warnBackground: '#FFF4E5',
  errorBackground: '#FDECEA',
  success: '#005424',
};

export const shadow = '0px 1px 3px rgba(30, 41, 59, 0.08)';

// Widest the column gets on big (web) screens; phones use the full width
export const MAX_PAGE_WIDTH = 480;
