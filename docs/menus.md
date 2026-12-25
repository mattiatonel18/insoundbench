# Menu bar and help

The menu bar sits under the title. Menus open with a click (and then follow the pointer), or with the
keyboard: Tab to the bar, Down/Enter opens a menu, Up/Down move, Right opens a submenu, Left closes it,
Escape closes everything.

| Menu       | Items                                                                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File       | New, Open, Save, Import SPICE                                                                                                                                                                                    |
| Edit       | Undo, Redo, Rotate, Mirror, Make a subcircuit, Open the subcircuit, Delete                                                                                                                                       |
| Simulation | Play / Stop, Oversampling (1x, 2x, 4x), Audio input (devices, virtual guitar, recording, file, tone, noise), Audio output                                                                                        |
| View       | Pedal / Pedalboard, Theme (Automatic, the built-in and loaded themes, Load theme, Save theme template), Measure (show or hide the oscilloscope, the spectrum and distortion, the frequency response), Side panel |
| Help       | Guide and tutorials, Tutorials (four short ones), Shortcuts, Documentation online                                                                                                                                |

The quick buttons under the menus (side panel, circuit name, drawing tools, rotate, mirror, undo,
play) stay: the menus hold the same actions with their names written out. Hidden measuring
instruments stay mounted and are not drawn.

## Development

- `src/menu.ts` is the model (`Menu`, `MenuItem`, helpers for the keyboard); `src/MenuBar.svelte`
  draws it and knows nothing about what the items do. `App.svelte` builds the menus from its state.
- `src/helpContent.ts` holds the guide and the tutorials in every language; a test checks that the
  languages have the same pages and the same number of steps.
- `src/HelpDialog.svelte` is the window (a `<dialog>`), opened on a page by id.
