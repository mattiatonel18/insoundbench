# Themes

The look of the page (colors, corner radius, font) is a **theme**: a list of CSS custom
properties. A new theme is a small JSON file, so changing the look does not need a change in the
code. The code is in `packages/ui/src/theme.ts` (the format and the built-in themes) and
`themeStore.ts` (what the browser remembers).

## Choosing a theme

The `Theme` list in the header has **Automatic** (the default: Dark or Light as the system
says), **Dark**, **Light**, **Blueprint**, and the themes loaded from files. The choice is
remembered in this browser (`localStorage`).

## A theme file

```json
{
  "name": "Amber",
  "scheme": "dark",
  "tokens": {
    "accent": "#ffb000",
    "accent-ink": "#201400",
    "radius": "2px"
  }
}
```

- `name`: up to 40 characters.
- `scheme`: `"dark"` or `"light"`. It sets the controls of the browser (fields, scroll bars), and
  tells which built-in theme gives the tokens that the file does not list.
- `tokens`: only the values that change are needed. **Save theme template** writes the file of
  the current theme with every token, to edit.

A theme that is loaded is kept in the browser (as the text of the file, checked again each time),
and is not sent anywhere.

## Tokens

| Token        | Used for                                                  |
| ------------ | --------------------------------------------------------- |
| `bg`         | the page                                                  |
| `surface`    | cards: side panel, properties, instruments                |
| `surface-2`  | buttons and fields                                        |
| `border`     | lines of cards, buttons and fields                        |
| `ink`        | text, and the lines of the symbols                        |
| `muted`      | secondary text                                            |
| `accent`     | the selected button, the focus, the controls              |
| `accent-ink` | text on the accent color                                  |
| `paper`      | the sheet of the schematic                                |
| `grid`       | the grid of the sheet                                     |
| `error`      | error messages                                            |
| `warning`    | warnings                                                  |
| `led`        | the light of an LED on the front panel                    |
| `radius`     | corner radius (`px` or `rem`, for example `6px`)          |
| `font`       | the font stack (letters, digits, spaces, `,` `'` `"` `-`) |

Colors are `#rgb`, `#rrggbb`, `#rrggbbaa`, or `rgb()`, `hsl()`, `oklch()`, `oklab()` with numbers.

## Safety

A theme file is data, and every value is checked: a color or a length of the forms above, a font
name with only the allowed characters. A value such as `url(...)` or one with `;` is refused (the
whole file is, with the name of the token), so a theme cannot load a file or add CSS.

## Not in a theme (yet)

The screens of the oscilloscope, the spectrum and the response keep their dark colors in every
theme, like the screen of a real instrument. The front panel has its own
choice, the **skin** (below), separate from the colors of the page.

## Front panel skins

The `Style` list of the front panel has **Plain** (the colors of the theme), **Stompbox** (a dark
enclosure with chrome knobs, scale marks, screws and a footswitch) and **Tweed** (a cream enclosure
with dark knobs). A skin is data in `packages/ui/src/panelSkin.ts`: seven colors
(`--p-box`, `--p-box-edge`, `--p-knob`, `--p-knob-high`, `--p-pointer`, `--p-text`, `--p-slot`) and
`detailed`, which draws the screws, the scale marks and the metal. To add one, add an object to
`SKINS` and its name `panel.skin.<id>` in both languages. The skin is chosen in this browser; it is
not saved in the circuit file.
