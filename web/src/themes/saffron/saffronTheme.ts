import { themePalette } from '@astryxdesign/core/palette';
import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

/**
 * Saffron Table brand theme: Astryx Neutral with a warm saffron accent, warm neutral surfaces
 * and Inter type. Every colour in the app comes from this theme (light and dark).
 */
export const saffronTheme = defineTheme({
  extends: neutralTheme,
  name: 'saffron',
  palette: themePalette({ accent: '#d2601a', neutral: '#77706a', recipe: 'astryx-oklch-v2' }),
  typography: { body: { family: 'var(--font-inter)', fallbacks: 'ui-sans-serif, system-ui, -apple-system, sans-serif' } },
  tokens: {
    // One brand fill in both modes, with readable text on it.
    '--color-accent': ['#c8561a', '#e2753a'],
    '--color-on-accent': ['#ffffff', '#1c1008'],
  },
});
