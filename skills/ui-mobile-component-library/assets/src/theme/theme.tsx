import { core, themes, type ThemeName, type ThemeTokens } from '@acme/design-tokens/react-native';
import { createContext, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

interface Theme {
  name: ThemeName;
  colors: ThemeTokens;
  core: typeof core;
}

const ThemeContext = createContext<Theme | null>(null);

/** `name` is the user's saved choice; without one the system setting is followed. */
export function ThemeProvider({ name, children }: { name?: ThemeName; children: ReactNode }) {
  const system = useColorScheme();
  const active: ThemeName = name ?? (system === 'dark' ? 'dark' : 'light');
  return <ThemeContext value={{ name: active, colors: themes[active], core }}>{children}</ThemeContext>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme needs a ThemeProvider');
  return theme;
}
