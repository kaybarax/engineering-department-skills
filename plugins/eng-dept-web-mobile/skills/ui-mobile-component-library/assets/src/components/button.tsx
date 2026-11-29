import { ActivityIndicator, Pressable, Text, type PressableProps } from 'react-native';
import { useTheme } from '../theme/theme';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style' | 'accessibilityRole' | 'role'> {
  /** Visible text; also the accessible name. */
  label: string;
  variant?: 'primary' | 'outline';
  loading?: boolean;
}

export function Button({ label, variant = 'primary', loading = false, disabled, ...props }: ButtonProps) {
  const { colors, core } = useTheme();
  const primary = variant === 'primary';
  const inactive = Boolean(disabled) || loading;
  const color = primary ? colors.colorOnPrimary : colors.colorContent;
  return (
    <Pressable
      {...props}
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      style={{
        // minHeight, not height: the button must grow with the user's text size.
        minHeight: core.sizeTouchTarget,
        minWidth: core.sizeTouchTarget,
        paddingHorizontal: core.space4,
        paddingVertical: core.space2,
        borderRadius: core.radiusMd,
        borderWidth: primary ? 0 : 1,
        borderColor: colors.colorOutline,
        backgroundColor: primary ? colors.colorPrimary : colors.colorCanvas,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: inactive ? 0.6 : 1,
      }}
    >
      {loading ? <ActivityIndicator color={color} /> : <Text style={{ color, fontSize: core.fontSizeMd }}>{label}</Text>}
    </Pressable>
  );
}
