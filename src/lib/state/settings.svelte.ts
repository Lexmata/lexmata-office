import { CAST } from '../sprites/cast';

export type CharacterStyle = 'sprites' | '3d';
const KEY = 'lexmata-office:style';

function load(): CharacterStyle {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'sprites' || saved === '3d') return saved;
  } catch {
    // Storage unavailable: use the default.
  }
  return 'sprites';
}

/** Display preferences, kept in the webview's local storage. */
class Settings {
  #style = $state<CharacterStyle>(load());

  /** Sprites need a generated cast; without one everyone is drawn in 3D. */
  get style(): CharacterStyle {
    return this.#style === 'sprites' && CAST.length > 0 ? 'sprites' : '3d';
  }

  set style(value: CharacterStyle) {
    this.#style = value;
    try {
      localStorage.setItem(KEY, value);
    } catch {
      // Not persisted; still applies for this session.
    }
  }
}

export const settings = new Settings();
