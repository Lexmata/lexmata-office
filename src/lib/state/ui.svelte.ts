/** What the pointer is on and which worker's panel is open. */
class UiState {
  hovered = $state<string | null>(null);
  selected = $state<string | null>(null);
  /** Appearance seed of each drawn worker, so the panel can customise them. */
  readonly seeds = new Map<string, string>();
}

export const ui = new UiState();
