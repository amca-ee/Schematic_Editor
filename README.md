# Schematic Editor

Draw power-electronics schematics as simply as in draw.io, using the symbols of
[upb-lea/Inkscape_electric_Symbols](https://github.com/upb-lea/Inkscape_electric_Symbols) (CC0 1.0), the way that
sheet draws them: on its 1.32 mm grid, at 0.265 mm lines, with its colours, labels and examples.

It is a local HTML app. On Windows it installs per user and runs in its own Edge app window, which you can pin to the
taskbar. Your drawings stay on your PC.

## Install (Windows)

1. Download `SchematicEditor-X.Y.Z.zip` from [Releases](https://github.com/emre-gurpinar/Schematic_Editor/releases)
   and unzip it.
2. Double-click `Install.cmd`. You don't need administrator rights, Python or Node: only Microsoft Edge, which
   Windows already has.
3. The editor opens. To pin it, right-click its taskbar button and choose **Pin to taskbar**. It also has a
   Start-menu and a desktop shortcut.

It installs into `%LOCALAPPDATA%\Amca\SchematicEditor`. Each time it starts, it checks this repository's latest
release. When there is a newer one, it downloads it, checks it against the release's `SHA256SUMS.txt`, installs it,
and keeps the previous version in `app.prev`. To uninstall, use **Settings > Apps > Schematic Editor**.

## Drawing

- **Parts**: click a symbol in the palette, then click the canvas; or drag it there. Search finds symbols by name.
  Every part comes at the sheet's standard size. To make one larger or smaller, drag a corner of the selected part
  (quarter steps; hold Shift for 1 % steps) or type its **Size (%)**. **Standard size** puts it back. Lines keep their width.
- **Wires**: drag from any pin, or press `W` and click. Wires snap to pins and to other wires, and junction dots
  appear by themselves. When you move, turn, mirror or size a part, its wires follow: they keep every connection
  and go around the parts in the way, without touching another net (only a pin you put onto one joins it). A wire
  passing through a moved pin stays put, and a short new wire joins it to the pin.
- **Examples**: at the top of the palette are the sheet's own circuits: LLC, phase-shifted full bridge, DAB, buck,
  boost, buck-boost, flyback, B6 rectifiers and inverters, B2 bridges, 3-level NPC and T-type, and the double pulse
  test. Click one to add it beside your drawing, or drag it where you want it, then edit it. The examples are built
  from whichever symbol sheet is in use, so they follow the sheet's updates. Whatever the sheet drew by hand (a
  winding, a diode turned 45°) comes as a *Graphic*. A Graphic moves, turns, sizes and takes wires like a part.
- **Arrows and labels**: voltage (`U`) and current (`I`) arrows, text (`T`) with `U_{in}`, `i_L`, `x^2` and
  `\alpha`, and boxes (`B`) for drivers and controllers.

| Keys | |
|---|---|
| `R` / `Shift+R` | rotate 90° clockwise / anticlockwise (also while placing or dragging) |
| `H` / `V` | mirror horizontally / vertically |
| `Esc` | cancel a drag (`Ctrl+Z` too) or the wire being drawn; else clear the selection |
| `Ctrl+L` / `Ctrl+Shift+L` | lock the selection / unlock everything; right-click a locked item to unlock just it |
| right click | menu for what is under the pointer; right drag pans |
| `Ctrl+C` `X` `V` `D`, `Ctrl+A` | copy, cut, paste, duplicate, select all |
| `Ctrl+Z` / `Ctrl+Y` | undo / redo |
| `#`, `F` | grid on/off, fit |
| `Ctrl+S` `O` `E` | save, open, export |

The **Drawing** panel (when nothing is selected) sets:

- the page: US or ISO sizes, custom, or fitted to the drawing;
- the background and the grid;
- the colour scheme: the symbol sheet's, Amca brand, MATLAB parula, or your own;
- the font and text size, also inside symbols;
- the line widths of wires and symbols.

A selected item can override its colour and line width. The **Amca logos** group places the brand marks in any of
the brand colours.

**Export** writes SVG (true millimetres, ready for Inkscape or a paper) or PNG (any dpi, written into the file). The
background can be the page's colour, transparent, white or any colour. An exported SVG opens again as an editable drawing.

## The symbol library

The editor ships with a copy of the sheet. On start it asks GitHub whether
`Inkscape_Symbols_All.svg` has changed upstream. If it has, a banner offers to pull the new sheet; the editor then
builds its palette and the examples from it. The **Symbols** button in the toolbar shows which sheet is in use. Pin
positions that the editor can't read from the drawings are corrected in `web/js/pinfix.js`.

Network use: two GET requests to GitHub (the symbol sheet and this repository's latest release). Nothing about your
drawings is sent. Open the app with `?offline` to skip both.

## Development

There is no build step: `web/index.html` runs as it is, from `file://` or any static server.

```powershell
npm install                     # Playwright, for the tests
npm test                        # unit tests (Node)
npm run test:browser            # the editor in Edge, driven by mouse and keyboard
npm run serve                   # http://localhost:8765
python tools/update_sheet.py    # bundle the latest upstream sheet into web/vendor/sheet.js
python tools/make_release.py    # dist/SchematicEditor-X.Y.Z.zip and SHA256SUMS.txt
```

`web/check.html` lists every symbol with the pins the editor found, for review. See [RELEASING.md](RELEASING.md)
for how a release is made.

## Credits

The symbols and the example circuits are from
[upb-lea/Inkscape_electric_Symbols](https://github.com/upb-lea/Inkscape_electric_Symbols), published under CC0 1.0.
The Amca logos (`web/js/logos.js`) are Amca brand assets. The symbol sheet's licence does not cover them.
