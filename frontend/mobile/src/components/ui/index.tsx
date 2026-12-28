import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { colors, radius, spacing, typography } from '@/theme/tokens';

const BADGE_STYLES: Record<string, { bg: string; fg: string; border: string }> = {
  DISPONIBLE: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  ONLINE: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  ACTIVO: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  APROBADA: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  FACTURADO: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  RECIBIDA: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  ok: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },
  up: { bg: colors.okSoft, fg: colors.ok, border: colors.okBorder },

  VINCULADO: { bg: colors.infoSoft, fg: colors.info, border: colors.infoBorder },
  CERRADO: { bg: colors.accentSoft, fg: colors.accent, border: '#B6DFDF' },

  PENDIENTE_EXPEDIENTE: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },
  PENDIENTE_CONCILIACION: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },
  PENDIENTE: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },
  ESCALADA: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },
  WARNING: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },
  degraded: { bg: colors.warnSoft, fg: colors.warn, border: colors.warnBorder },

  CUARENTENA: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  VENCIDO: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  OFFLINE: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  LOCKED: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  RECHAZADO: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  RECHAZADA: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  CRITICAL: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
  down: { bg: colors.critSoft, fg: colors.crit, border: colors.critBorder },
};

export function StatusBadge({ value }: { value: string }) {
  const palette = BADGE_STYLES[value] ?? {
    bg: colors.surfaceMuted,
    fg: colors.inkSecondary,
    border: colors.border,
  };
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.badgeText, { color: palette.fg }]}>{value}</Text>
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
}) {
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.buttonBase,
        variant === 'primary' ? styles.btnPrimary : null,
        variant === 'secondary' ? styles.btnSecondary : null,
        variant === 'danger' ? styles.btnDanger : null,
        variant === 'ghost' ? styles.btnGhost : null,
        isDisabled ? styles.btnDisabled : null,
        pressed && !isDisabled ? styles.btnPressed : null,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' || variant === 'danger' ? colors.inkInverse : colors.accent}
        />
      ) : (
        <Text
          style={[
            styles.btnText,
            variant === 'primary' || variant === 'danger'
              ? styles.btnTextInverse
              : styles.btnTextAccent,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function FeedbackBanner({
  kind,
  title,
  message,
  traceId,
}: {
  kind: 'success' | 'error' | 'warning' | 'info';
  title?: string;
  message: string;
  traceId?: string | null;
}) {
  const boxStyle =
    kind === 'success'
      ? styles.bannerOk
      : kind === 'error'
        ? styles.bannerCrit
        : kind === 'warning'
          ? styles.bannerWarn
          : styles.bannerInfo;
  const textColor =
    kind === 'success'
      ? colors.ok
      : kind === 'error'
        ? colors.crit
        : kind === 'warning'
          ? colors.warn
          : colors.info;

  return (
    <View style={[styles.banner, boxStyle]}>
      {title ? <Text style={[styles.bannerTitle, { color: textColor }]}>{title}</Text> : null}
      <Text style={[styles.bannerMsg, { color: colors.inkPrimary }]}>{message}</Text>
      {traceId ? (
        <Text style={styles.bannerTrace}>traceId: {traceId}</Text>
      ) : null}
    </View>
  );
}

export function EmptyState({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.emptyBox}>
      <Text style={typography.subheading}>{title}</Text>
      {subtitle ? <Text style={[typography.caption, styles.emptySub]}>{subtitle}</Text> : null}
    </View>
  );
}

export function LoadingView({ label = 'Cargando información...' }: { label?: string }) {
  return (
    <View style={styles.loadingBox}>
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={[typography.caption, styles.loadingLabel]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
    fontFamily: 'monospace',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  buttonBase: {
    minHeight: 44,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: colors.accent,
  },
  btnSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  btnDanger: {
    backgroundColor: colors.crit,
  },
  btnGhost: {
    backgroundColor: colors.surfaceMuted,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  btnPressed: {
    opacity: 0.85,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  btnTextInverse: {
    color: colors.inkInverse,
  },
  btnTextAccent: {
    color: colors.accent,
  },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  bannerOk: {
    backgroundColor: colors.okSoft,
    borderColor: colors.okBorder,
  },
  bannerCrit: {
    backgroundColor: colors.critSoft,
    borderColor: colors.critBorder,
  },
  bannerWarn: {
    backgroundColor: colors.warnSoft,
    borderColor: colors.warnBorder,
  },
  bannerInfo: {
    backgroundColor: colors.infoSoft,
    borderColor: colors.infoBorder,
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  bannerMsg: {
    fontSize: 13,
    lineHeight: 18,
  },
  bannerTrace: {
    marginTop: 4,
    fontSize: 11,
    color: colors.inkSecondary,
    fontFamily: 'monospace',
  },
  emptyBox: {
    padding: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptySub: {
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  loadingBox: {
    padding: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingLabel: {
    marginTop: spacing.md,
  },
});
