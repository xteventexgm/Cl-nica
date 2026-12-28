export const colors = {
  canvas: '#F6F8F9',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF3F5',
  border: '#DDE5E9',
  borderStrong: '#C5D3DA',

  inkPrimary: '#10242D',
  inkSecondary: '#4F6670',
  inkInverse: '#FFFFFF',

  accent: '#0E6F73',
  accentDark: '#0A5659',
  accentSoft: '#E6F4F4',

  ok: '#157F56',
  okSoft: '#E8F7F0',
  okBorder: '#B7E4CE',

  warn: '#B86B14',
  warnSoft: '#FEF5E7',
  warnBorder: '#F5D099',

  crit: '#BE2B35',
  critSoft: '#FDECEE',
  critBorder: '#F5BCC1',

  info: '#1D64A6',
  infoSoft: '#EBF4FC',
  infoBorder: '#BCD8F3',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  pill: 999,
} as const;

export const typography = {
  title: { fontSize: 20, fontWeight: '700' as const, color: colors.inkPrimary },
  heading: { fontSize: 16, fontWeight: '600' as const, color: colors.inkPrimary },
  subheading: { fontSize: 14, fontWeight: '600' as const, color: colors.inkPrimary },
  body: { fontSize: 14, fontWeight: '400' as const, color: colors.inkPrimary },
  caption: { fontSize: 12, fontWeight: '400' as const, color: colors.inkSecondary },
  mono: { fontSize: 12, fontWeight: '500' as const, fontFamily: 'monospace' },
};
