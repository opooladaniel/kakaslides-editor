/** The keyboard shortcuts, as the in-app list shows them. "Mod" is Ctrl on Windows and Linux, ⌘ on a Mac. */
export interface ShortcutGroup {
  title: string
  rows: { keys: string[]; what: string }[]
}

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: 'Playing',
    rows: [
      { keys: ['Space'], what: 'Play or pause' },
      { keys: ['J', 'K', 'L'], what: 'Play backwards, stop, play forwards (press J or L again for 2×, 4×, 8×)' },
      { keys: ['Shift+L'], what: 'Loop on or off' },
      { keys: ['F'], what: 'Fullscreen preview' }
    ]
  },
  {
    title: 'Moving along the timeline',
    rows: [
      { keys: ['←', '→'], what: 'One frame back or forward (with Shift: ten)' },
      { keys: ['↑', '↓'], what: 'Previous or next slide (Page Up and Page Down do the same)' },
      { keys: ['Home', 'End'], what: 'Start or end of the video' },
      { keys: ['[', ']'], what: 'Previous or next marker' },
      { keys: ['=', '-', '0'], what: 'Zoom the timeline in, out, or back to the whole video' }
    ]
  },
  {
    title: 'Editing',
    rows: [
      { keys: ['S', 'Mod+B'], what: 'Split the slide at the playhead (or the selected music clip)' },
      { keys: ['Q', 'W'], what: 'Trim the slide under the playhead: cut off what comes before it (Q) or after it (W)' },
      { keys: ['M'], what: 'Add a marker at the playhead' },
      { keys: ['Delete'], what: 'Delete the selected layer, music clip or slides' },
      { keys: ['Mod+D'], what: 'Duplicate the slide, or the selected layer or music clip' },
      { keys: ['Mod+C', 'Mod+X', 'Mod+V'], what: 'Copy, cut and paste slides (they go in after the selected slide), or the selected layer or music clip (it goes in at the playhead)' },
      { keys: ['Alt+←', 'Alt+→'], what: 'Move the selected slide one place earlier or later' },
      { keys: ['Alt+Shift+←', 'Alt+Shift+→'], what: 'Make the selected slide one frame shorter or longer (with Mod: ten)' },
      { keys: ['Mod+click', 'Shift+click'], what: 'Select several slides (the panel then edits them all)' },
      { keys: ['Shift+↑', 'Shift+↓'], what: 'Grow or shrink the selection by one slide' },
      { keys: ['Shift+Home', 'Shift+End'], what: 'Select from here to the first or the last slide' },
      { keys: ['Mod+A'], what: 'Select every slide' },
      { keys: ['N'], what: 'Beat magnet on or off' },
      { keys: ['Esc'], what: 'Leave the selected layer, or clear a selection of several slides' },
      { keys: ['Mod+Z'], what: 'Undo' },
      { keys: ['Mod+Shift+Z', 'Mod+Y'], what: 'Redo' }
    ]
  },
  {
    title: 'Project',
    rows: [
      { keys: ['Mod+S'], what: 'Save' },
      { keys: ['Mod+Shift+S'], what: 'Save as' },
      { keys: ['Mod+O'], what: 'Open a project' },
      { keys: ['Mod+N'], what: 'New project' },
      { keys: ['Mod+E'], what: 'Export page' },
      { keys: ['?', 'F1'], what: 'This list' }
    ]
  }
]

/** "Mod+Shift+S" as this computer's keyboard says it */
export function keyLabel(keys: string, mac: boolean): string {
  return keys.replace(/Mod/g, mac ? '⌘' : 'Ctrl')
}
