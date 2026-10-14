// Rally VT design tokens for the events screens (from the events wireframes' Tailwind config)
export const rally = {
  primary: '#67022b',
  primaryContainer: '#861f41',
  primaryFixed: '#ffd9df',
  onPrimaryFixed: '#3f0017',
  secondary: '#994700',
  secondaryContainer: '#ff8934',
  onSecondaryContainer: '#662d00',
  secondaryFixed: '#ffdbc8',
  onSecondaryFixed: '#321300',
  tertiary: '#003a26',
  tertiaryContainer: '#005338',
  tertiaryFixed: '#85f8c4',
  onTertiaryFixed: '#002114',
  liveEmerald: '#10B981',
  burntOrangeTint: '#FDF2E9',
  // Neutral grays, matching the login, profile, and Create Event screens
  surface: '#f8f9fa',
  surfaceContainerLowest: '#ffffff',
  surfaceContainerLow: '#f2f4f7',
  surfaceContainer: '#eceef1',
  surfaceContainerHigh: '#e6e8eb',
  surfaceContainerHighest: '#e0e3e6',
  surfaceDim: '#d2d6db',
  onSurface: '#1e232a',
  onSurfaceVariant: '#4b5563',
  inverseSurface: '#2b2f36',
  inverseOnSurface: '#f1f3f5',
  outlineVariant: '#d1d5db',
  cardBorder: '#e1e4e8', // edge of white cards on the gray page

  error: '#ba1a1a',
  errorContainer: '#ffdad6',
  // Invite-only events (always paired with a lock icon + label, never color alone)
  invite: '#5B4B8A',
  inviteTint: '#EEEAF7',
  white: '#ffffff',
};

// Font files loaded in app/events/_layout.tsx
export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  semiBold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extraBold: 'PlusJakartaSans_800ExtraBold',
};

// Text styles matching the wireframe type scale
export const type = {
  displayLg: { fontFamily: fonts.extraBold, fontSize: 32, lineHeight: 38, letterSpacing: -0.96 },
  headlineLg: { fontFamily: fonts.bold, fontSize: 21, lineHeight: 26, letterSpacing: -0.42 },
  headlineSm: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, letterSpacing: -0.16 },
  titleMd: { fontFamily: fonts.semiBold, fontSize: 15, lineHeight: 20 },
  bodyLg: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyMd: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  labelMd: { fontFamily: fonts.semiBold, fontSize: 12, lineHeight: 16, letterSpacing: 0.12 },
  labelSm: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, letterSpacing: 0.44 },
};

export const GUTTER = 16;

export const shadow = {
  sm: {
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  md: {
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  lg: {
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
};
