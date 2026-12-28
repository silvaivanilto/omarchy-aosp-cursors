# AOSP Cursors for Omarchy

![Banner](assets/banner.png)

A cursor theme for [Omarchy](https://omarchy.org), converted from the cursor vector assets
found in the Android Open Source Project source code.

- Fitted to the pixel grid at every size, so edges stay sharp at 1x, 1.25x, 1.5x, 2x and so on
- Hyprcursor shapes for Hyprland, plus XCursor files for GTK, Qt and XWayland apps

## Installation

Install the build tools (Node.js 22.2 or newer is needed):

```bash
sudo pacman -S --needed git nodejs resvg hyprcursor
```

Then download, build, install and apply the theme:

```bash
git clone https://github.com/silvaivanilto/omarchy-aosp-cursors.git
cd omarchy-aosp-cursors
node src/build.js --install
```

The theme is installed to `~/.local/share/icons/aosp`. Apps that were already open may need a
restart to show the new cursors. To switch back to it later:

```bash
omarchy cursors set aosp
```

`omarchy cursors install <url>` doesn't work with this repository, since the theme has to be
built first.

To uninstall, pick another cursor set and delete the directory:

```bash
omarchy cursors set Adwaita
rm -r ~/.local/share/icons/aosp
```

## Customization

Rebuild after changing any of these files:

| File | Contents |
| --- | --- |
| `assets/color_map.json` | Fill and stroke colors |
| `assets/name_map.json` | Android pointer names and their standard names |
| `assets/alias.list` | Alternative cursor names |
| `src/config.js` | Sizes, shadow and adjustments for specific cursors |

The shadow can also be changed for a single build with environment variables. Blur and offset
are in drawing units (a cursor is 24 units wide):

| Variable | Default | Description |
| --- | --- | --- |
| `ADD_SHADOW` | `true` | Set to `false` to remove the shadow |
| `SHADOW_BLUR` | `0.55` | Blur radius |
| `SHADOW_OFFSET_Y` | `0.75` | Vertical offset |
| `SHADOW_OPACITY` | `0.3` | Opacity, from 0 to 1 |

```bash
ADD_SHADOW=false node src/build.js --install
```

## Development

| Command | Description |
| --- | --- |
| `node src/build.js` | Build into `output/` without installing |
| `node src/preview.js` | Open a page to inspect and try the cursors (build first) |
| `node --test` | Run the tests (needs `unzip`) |

`rsvg-convert` (from `librsvg`) is used if `resvg` isn't installed.

| Path | Contents |
| --- | --- |
| `assets/vector/` | Android drawables and hotspots |
| `src/build.js` | Entry point of the build |
| `src/config.js` | Settings |
| `src/assets.js` | Reads the files in `assets/` |
| `src/draw.js`, `src/hinting.js` | Draw the cursors as SVG, fitted to the pixel grid |
| `src/raster.js` | Converts SVG to pixels and pixels to PNG |
| `src/xcursor.js`, `src/hyprcursor.js` | Write the two cursor formats |
| `src/install.js` | Installs and applies the theme |
| `src/system.js` | Helpers for running programs |
| `src/preview.js`, `src/preview.html` | Preview page |
| `test/` | End-to-end tests |

## Credits

Based on [aosp-cursors](https://github.com/Tech-Tac/aosp-cursors) by Tech-Tac, modified for
Omarchy since December 2026. The cursors were drawn for the Android Open Source Project.

## License

The code is licensed under the GPLv3, see `LICENSE`.

The Android assets, in this repository and in the built theme, are property of their respective
owners and licensed under the Apache 2.0 license, see `NOTICE`. They were modified: converted
to other formats, given drop shadows, fitted to the pixel grid, with small details redrawn, a
thicker line in the no-drop cursor, an outline around the wait cursor, and a corrected hotspot
in the handwriting cursor.
