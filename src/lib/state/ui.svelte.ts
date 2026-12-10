/** What the pointer is on and which worker's panel is open. */
class UiState {
  hovered = $state<string | null>(null);
  selected = $state<string | null>(null);
}

export const ui = new UiState();
