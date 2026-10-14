// RallyVT "Collegiate Modern" tokens for the sign up / log in screens.
// Source of truth: login/DESIGN.md (from Stitch project 891617309698582319)
import type { TextStyle, ViewStyle } from 'react-native';

export const ac = {
  primary: '#67022b',
  onPrimary: '#ffffff',
  primaryContainer: '#861f41',
  primaryFixed: '#ffd9df',
  onPrimaryFixedVariant: '#851e40',
  secondary: '#994700',
  onSecondary: '#ffffff',
  secondaryContainer: '#ff8933',
  secondaryFixed: '#ffdbc8',
  onSecondaryFixed: '#321300',
  tertiary: '#003a17',
  tertiaryContainer: '#005424',
  error: '#ba1a1a',
  surfaceContainerLow: '#f2f4f7',
  surfaceContainer: '#eceef1',
  surfaceContainerHigh: '#e6e8eb',
  surfaceContainerHighest: '#e0e3e6',
  onSurface: '#191c1e',
  foreground: '#1F1F1F',
  foregroundMuted: '#555555',
  surfaceBase: '#FFFFFF',
  surfaceSubtle: '#F8F9FA',
  hokieStone: '#75787B',
  borderSubtle: '#E5E7EB',
};

// Hex color + alpha (0-1) -> rgba(), for the "bg-primary-fixed/40" style tints
export function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// Font files loaded in app/auth/_layout.tsx
export const interFonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semiBold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

// letterSpacing is in px in React Native, so em values are multiplied by font size
function t(fontFamily: string, fontSize: number, lineHeight: number, em = 0): TextStyle {
  return { fontFamily, fontSize, lineHeight, letterSpacing: em * fontSize };
}

export const at = {
  display: t(interFonts.bold, 30, 36, -0.02),
  headlineLg: t(interFonts.bold, 24, 30, -0.015),
  headlineMd: t(interFonts.semiBold, 20, 26, -0.01),
  headlineSm: t(interFonts.semiBold, 18, 24),
  titleMd: t(interFonts.semiBold, 16, 22),
  titleSm: t(interFonts.semiBold, 14, 20, 0.01),
  bodyLg: t(interFonts.regular, 16, 24),
  bodyMd: t(interFonts.regular, 14, 20),
  bodySm: t(interFonts.regular, 13, 18, 0.01),
  labelLg: t(interFonts.semiBold, 14, 18, 0.01),
  labelMd: t(interFonts.medium, 12, 16, 0.02),
  labelSm: t(interFonts.semiBold, 11, 14, 0.03),
};

export const radius = { sm: 4, lg: 8, xl: 12, full: 9999 };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

// Onboarding screens use 24px side padding (px-6 in the wireframes)
export const SCREEN_PADDING = 24;
export const MAX_WIDTH = 560;

export const elevation: Record<'sm' | 'md' | 'header', ViewStyle> = {
  sm: {
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  md: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  header: {
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
};
