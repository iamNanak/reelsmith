/**
 * Theme palettes for data visuals: each token as `#rrggbbaa`. A plan names a theme on each
 * visual (`style-default` unless set); an unknown name falls back to the default with a warning.
 */
export interface ThemePalette {
  readonly id: string;
  readonly colors: {
    readonly accent: string;
    readonly neutral: string;
    readonly text: string;
    readonly background: string;
    /** A board's winning item (motion Phase 2 `win` action). */
    readonly win: string;
    /** A board's losing item (`lose` action), drawn tinted and dimmed. */
    readonly lose: string;
  };
}

/** Matches the default caption look (white text, yellow highlight). */
const STYLE_DEFAULT: ThemePalette = {
  id: 'style-default',
  colors: {
    accent: '#FFD600FF',
    neutral: '#8A8F98FF',
    text: '#FFFFFFFF',
    background: '#000000B3',
    win: '#2FD06AFF',
    lose: '#FF5050FF',
  },
};

const LIGHT: ThemePalette = {
  id: 'light',
  colors: {
    accent: '#1F6FEBFF',
    neutral: '#6E7781FF',
    text: '#111111FF',
    background: '#FFFFFFE6',
    win: '#1A7F37FF',
    lose: '#CF222EFF',
  },
};

/** The default look on an opaque backdrop: a full-screen B-roll cover hides the speaker completely. */
const COVER: ThemePalette = {
  id: 'cover',
  colors: { ...STYLE_DEFAULT.colors, background: '#0E1117FF' },
};

/** Cards on a white stage (R32 look): dark ink, the key word on a yellow box. */
const PAPER: ThemePalette = {
  id: 'paper',
  colors: {
    accent: '#FFD600FF',
    neutral: '#6E7781FF',
    text: '#1E1D1CFF',
    background: '#FFFFFFFF',
    win: '#1A7F37FF',
    lose: '#CF222EFF',
  },
};

const PALETTES: readonly ThemePalette[] = [STYLE_DEFAULT, LIGHT, COVER, PAPER];

export function themeIds(): string[] {
  return PALETTES.map((palette) => palette.id);
}

/** The palette for `id`, or undefined when no theme has that name. */
export function findTheme(id: string): ThemePalette | undefined {
  return PALETTES.find((palette) => palette.id === id);
}

export function defaultTheme(): ThemePalette {
  return STYLE_DEFAULT;
}
