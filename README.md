# Schematic Editor

Draw power-electronics schematics as simply as in draw.io, using the symbols of
[upb-lea/Inkscape_electric_Symbols](https://github.com/upb-lea/Inkscape_electric_Symbols) (CC0 1.0), the way that
sheet draws them: on its 1.32 mm grid, at 0.265 mm lines, with its colours, labels and examples.

It is a local HTML app. On Windows it installs per user and runs in its own Edge app window, which you can pin to the
taskbar. Your drawings stay on your PC.

![The editor: the symbol palette on the left, a B6 inverter from the examples on the page, the drawing's settings on the right](docs/pictures/editor.png)

## Install (Windows)

You need no administrator rights, Python or Node: only Microsoft Edge, which Windows already has.

1. Download `SchematicEditor-Setup-X.Y.Z.exe` from the
   [latest release](https://github.com/amca-ee/Schematic_Editor/releases/latest). The setup isn't signed, so
   Edge may hold it as *not commonly downloaded*: in the download's **…** menu, choose **Keep**, then **Keep anyway**.
2. Run it. Windows SmartScreen may say *Windows protected your PC*: choose **More info**, then **Run anyway**.
3. A window lists the steps: Microsoft Edge found, the editor copied, the launcher and the shortcuts made. Then the
   editor opens. If anything fails, the window stays open with the error and, once the installer has started its
   log, the log's path.
4. To pin it, right-click its taskbar button and choose **Pin to taskbar**. It also has a Start-menu and a desktop
   shortcut.

The release also has `SchematicEditor-X.Y.Z.zip`, the same editor without the exe: unzip it and double-click
`Install.cmd`. Both take the installer's options, for example `SchematicEditor-Setup-X.Y.Z.exe -NoDesktopShortcut`.

It installs into `%LOCALAPPDATA%\Amca\SchematicEditor` and keeps itself up to date with this repository's releases.
Each time it starts, it checks for the latest release. When there is a newer one, it downloads it, checks it against
the release's `SHA256SUMS.txt`, installs it, and keeps the previous version in `app.prev`. On a slow connection the editor opens after a few seconds
with the version it has and finishes the update in the background. While the editor is open, it checks again every
hour and installs a new release as soon as it is out. A bar then offers **Restart now**: the editor reopens on the new
release, with your drawing as it was (a drawing too large for the automatic backup is saved to its file first). Click the version next to the title (**About**) to
see the latest release or check now. To turn updates off, set `"autoUpdate": false` in the install folder's
`config.json`. To uninstall, use **Settings > Apps > Schematic Editor**.

## A first drawing

1. Open **Examples** at the top of the palette and click one, or start from an empty page with the symbols below
   them.

   <img src="docs/pictures/step1-examples.png" alt="The Examples group of the palette: LLC, phase-shifted full bridge, DAB, boost, buck and more" width="240">

2. Move parts as you like: the wires follow and keep every connection. Here the buck converter's inductor and
   right-hand source are moved right and down together:

   | The buck converter from the examples | Its output side moved |
   |---|---|
   | ![The buck converter example](docs/pictures/step2-buck.png) | ![The same circuit with the inductor and the right-hand source moved; the wires follow](docs/pictures/step3-moved.png) |

3. Name the parts (double-click a name or a value, or select the part and press `F2`, and type), add arrows and
   texts, and set the page, colours and line widths in the **Drawing** panel.
4. **Export** (`Ctrl+E`) writes the drawing, cropped, or the whole page: an SVG in true millimetres or a PNG at the
   resolution you choose, on the page's colour, white or a transparent background.

   ![The Export dialog, PNG at 300 dpi](docs/pictures/step4-export.png)

## Drawing

- **Parts**: click a symbol in the palette, then click the canvas; or drag it there. Search (`Ctrl+F` or `/`) finds
  symbols by name and by the words engineers type (gnd, op amp, nmos, dc source); `Enter` picks the first, and `Enter`
  again places it in the middle of the view. Parts get the next free name as
  they come (R_1, L_1, T_1, U_1 for a source), and their label goes on a side of the part no wire leaves from.
  Every part comes at the sheet's standard size. To make one larger or smaller, drag a corner of the selected part
  (quarter steps; hold Shift for 1 % steps) or type its **Size (%)**. **Standard size** puts it back. Lines keep their width.
- **Wires**: point at a part to see its pins, then drag from one (the cursor is a crosshair over it); or press `W` and
  click. Wires snap to pins and to other wires, and junction dots appear by themselves. A wire end on nothing gets a
  red ring, and the status bar counts the open ends: click the count to see them. A part's own free pins (a gate left
  open) show when you point at it. When you move, turn, mirror or size a part, its wires follow: they keep every
  connection and go around the parts in the way, without touching another net (only a pin you put onto one joins it).
  A wire passing through a moved pin stays put, and a short new wire joins it to the pin.
- **Examples**: at the top of the palette are the sheet's own circuits: LLC, phase-shifted full bridge, DAB, buck,
  boost, buck-boost, flyback, B6 rectifiers and inverters, B2 bridges, 3-level NPC and T-type, and the double pulse
  test. Click one to add it beside your drawing, or drag it where you want it, then edit it. The examples are built
  from whichever symbol sheet is in use, so they follow the sheet's updates. Whatever the sheet drew by hand (a
  winding, a diode turned 45°) comes as a *Graphic*. A Graphic moves, turns, sizes and takes wires like a part.
- **Drawings**: after the symbols, the palette has the sheet's other drawings: lab equipment (oscilloscopes, a
  signal generator, impedance and power analysers, a source or load, a coaxial cable), waveforms and plots (square,
  sawtooth, triangle and sine waves, noise, axes, a B-H curve), hardware (heat sinks, PCBs, TO-247 and TO-220,
  power modules, chips, cores and toroids, motors), energy icons (PV, wind, houses, a car and its charger) and
  ladder-logic contacts and coils. Each comes as a Graphic; the labels of axes (*f*(*t*), *t*, *B*, *H*) come as texts
  you can edit, and the contacts and coils take wires at their leads.
- **Arrows, text and boxes**: an arrow (`A`) is dragged from its tail to its head, then you type its label. Its colour
  is in its properties, with the scheme's Voltage and Current colours among them. Text (`T`): click and type. Boxes
  (`B`) are for drivers and controllers.
- **Basic shapes**: square, rectangle, rounded rectangle, circle, ellipse, triangle and diamond, near the top of the
  palette. Click one, then click where it goes, or drag from corner to corner to give it its size (`Shift`: as wide as
  high). Any corner sizes it later (the bottom right one
  when it is small on the screen); a square and a circle keep their proportions unless you hold `Shift`. Double-click
  inside it to type its text. Its line, fill, dashes and kind of shape are in its properties.
- **Groups**: `Ctrl+G` makes one thing of what is selected; groups can be put in groups. Click the group again to take
  one part of it, and press `Esc` to go back to the group.
- **What is on top**: when things overlap, `Ctrl+]` brings the selection forward and `Ctrl+[` sends it backward, past the
  next thing it overlaps; with `Shift` it goes to the front or to the back. The same four are in the properties and in
  the right-click menu. Whatever you have not moved keeps the usual order: boxes, wires, parts, arrows, texts.
- **Copy and paste**: `Ctrl+V` puts the copy where the mouse is. If you have not moved the mouse since the copy or the
  last paste, it goes beside the last one.
- **Editing text**: double-click a text, an arrow or inside a box to edit its text or label where it is, or select it and
  press `F2` or `Enter`. On a part's label, a double-click edits the line you click, its name or its value. A
  double-click on a wire (or `F2` with the wire selected) puts a label beside it, above a horizontal wire or right of
  a vertical one. The fields in the properties say how to type indices and symbols. `Enter` keeps it, `Shift+Enter`
  starts a new line in a text or a box, and `Esc` leaves it as it was.
- **Labels in LaTeX**: every text and label is typed as LaTeX math. With italic on, letters are italic, while digits,
  units after a number (100 µH), capital Greek and `\text{…}` stay upright, as the symbol sheet asks.
  - Indices: `U_in`, `i_{L,max}`, `x^2`, `e^{-t/\tau}`, nested `x_{a_b}`. `I_{rms}^2` puts both on one letter.
    Without braces, the whole word (`U_in`) or a signed number (`s^-1`) is the index.
  - Symbols: `\alpha` … `\Omega` (with `\varphi` and `\varepsilon`), `\pm \times \cdot`, `\leq \neq \approx \propto`,
    `\to \Rightarrow`, `\sum \int \infty \partial \angle`, and `\degree \ohm \micro`.
  - Fonts: `\mathrm{rms}` or `\text{max}` upright, `\mathit{i}` italic, `\mathbf{B}` bold, `\mathcal{L}`, `\mathbb{R}`.
    `\sin`, `\cos` and `\ln` are set upright.
  - Accents: `\hat{u}`, `\bar{x}`, `\dot{x}`, `\tilde{n}`, `\vec{v}`, `\underline{U}`, `\overline{AB}`. `\not=` gives ≠.
  - Fractions and roots: `\frac{1}{2\pi f}` gives 1/2π*f*; next to another factor a fraction is put in parentheses,
    so `\frac{1}{2}LI^2` gives (1/2)*LI*². `\sqrt{LC}` gives √(*LC*), `\sqrt[3]{x}` gives ∛*x*.
  - Spaces: `\,` `\;` `\quad`, and `\!` steps back. A space after a command only ends it: `\Delta U` gives Δ*U*. To
    keep one, write `\Omega{} load` or `\Omega\ load`.
  - `\_ \^ \{ \} \% \$ \# \& \\` type the character. An unknown command shows as typed.
- **Pages**: a new drawing starts on a US Letter page, landscape. Its page is in the drawing's properties (ISO, US,
  custom, or fitted to the drawing), and Settings sets the one new drawings start on.

| Keys | |
|---|---|
| `W` `A` `T` `B` | wire, arrow, text, box |
| double-click, `F2`, `Enter` | edit a text, a label, a name or a value where it is; on a wire: a label beside it |
| `R` or `Ctrl+R` / `Shift+R` | rotate 90° clockwise / anticlockwise (also while placing or dragging) |
| `H` / `V` | mirror horizontally / vertically |
| `Esc` | end the wire being drawn (it keeps what you clicked), cancel a drag (`Ctrl+Z` too); else from a part to its group, then clear the selection |
| `Ctrl+L` / `Ctrl+Shift+L` | lock the selection / unlock everything; right-click a locked item to unlock just it |
| `Ctrl+G` / `Ctrl+Shift+G` | group the selection, so that it is clicked, moved, turned, copied and deleted as one / ungroup; click a part of a selected group again to select it alone, `Esc` goes back to the group |
| `Ctrl+]` / `Ctrl+[` | bring the selection forward / send it backward, past the next thing it overlaps; with `Shift` to the front / to the back |
| right click, `Shift+F10` | menu for what is under the pointer or for the selection; right drag pans |
| `Ctrl+C` `X` `V` `D`, `Ctrl+A` | copy, cut, paste (where the mouse is), duplicate, select all |
| `Ctrl+Z` / `Ctrl+Y` | undo / redo |
| `F` or `Ctrl+0` / `Shift+F` | zoom to the drawing / the whole page; `+` `−` zoom in and out |
| `#` | grid on/off |
| `Ctrl+F` or `/` | search the symbols (also from a field); `Enter` picks a symbol, `Enter` again places it |
| `Ctrl+S` `O` `E` | save, open, export (also while typing in a field: what you typed is kept) |
| `F1` | all the keys and tips (also from a field) |

The **Drawing** panel (when nothing is selected) sets:

- the page: US or ISO sizes, custom, or fitted to the drawing;
- the background and the grid;
- the colour scheme: the symbol sheet's, Amca brand, MATLAB parula, or your own;
- the font and text size, also inside symbols (Amca's Programme and AMCA Reckless when they are installed);
- the line widths of wires and symbols.

A selected item can override its colour (the scheme's colours that suit it, **More colours** for the rest, or
any colour) and line width. The **Amca logos** group places the brand marks in any of
the brand colours.

**Export** writes SVG (true millimetres, ready for Inkscape or a paper) or PNG (any dpi, written into the file), of
the drawing cropped (the first choice), the selection or the whole page, each with its size. The
background can be the page's colour, transparent, white or any colour. An exported SVG opens again as an editable drawing.

## PLECS and LTspice schematics

**Open** (`Ctrl+O`) also reads PLECS models (`.plecs`) and LTspice schematics (`.asc`), or drop the file on the drawing.
The result is a normal drawing, with the symbol sheet's symbols, that you move, change and export like any other. The
file itself is only read: **Save** asks for a new drawing file.

| A PLECS sheet, as imported | An LTspice schematic, as imported |
|---|---|
| ![A buck converter imported from PLECS, with its PWM control as a block](docs/pictures/import-plecs.png) | ![A buck converter imported from LTspice](docs/pictures/import-ltspice.png) |

- What comes over: the parts with their names and values, the wires and what they connect, net labels, notes and
  frames. Simulation settings and SPICE directives stay behind.
- A PLECS model with subsystems asks which sheet to import; each sheet becomes a drawing of its own. In a power circuit
  the control signals are grey, thermal connections orange, magnetic ones violet and mechanical ones blue, in the symbol
  sheet's colours; in another colour scheme they take that scheme's.
- What is commented out in a PLECS model is drawn in grey, and the summary says so.
- A component without a symbol on the sheet becomes a box with its name and its connections.
- LTspice keeps the symbols of its ICs in files of their own (`.asy`), not in the schematic. Such a part is a box at
  first, with its connections worked out from where the wires end: check them. The summary offers **Add symbol files …**:
  choose the part's `.asy` file and it is drawn as LTspice draws it, with its real pins. Dropping the `.asc` and the
  `.asy` files together does the same.
- Long values (a PWL source's list, say) are not written beside the part.
- After an import the editor compares the drawing's connections with the file's, and says so when two nets touch or one
  is broken. Check the drawing against the original before you rely on it.

## The examples

The palette's examples are the circuits of the symbol sheet, as the editor builds them. Add one and change it to start
a drawing quickly. These pictures are the editor's own PNG exports (`node tools/readme_pictures.js` makes them again).

| | |
|---|---|
| **LLC converter**<br>![LLC converter](docs/examples/llc.png) | **LLC converter, centre-tapped rectifier**<br>![LLC converter, centre-tapped rectifier](docs/examples/llc-ct.png) |
| **Phase-shifted full bridge**<br>![Phase-shifted full bridge](docs/examples/psfb.png) | **Phase-shifted full bridge, centre-tapped rectifier**<br>![Phase-shifted full bridge, centre-tapped rectifier](docs/examples/psfb-ct.png) |
| **Dual active bridge**<br>![Dual active bridge](docs/examples/dab.png) | **Boost converter**<br>![Boost converter](docs/examples/boost.png) |
| **Buck converter**<br>![Buck converter](docs/examples/buck.png) | **Buck-boost converter**<br>![Buck-boost converter](docs/examples/buck-boost.png) |
| **Flyback converter**<br>![Flyback converter](docs/examples/flyback.png) | **B6 diode rectifier**<br>![B6 diode rectifier](docs/examples/b6-diode.png) |
| **B6 thyristor rectifier**<br>![B6 thyristor rectifier](docs/examples/b6-thyristor.png) | **B6 half-controlled rectifier**<br>![B6 half-controlled rectifier](docs/examples/b6-half.png) |
| **B6 active rectifier (IGBT)**<br>![B6 active rectifier (IGBT)](docs/examples/b6-active.png) | **B6 inverter (IGBT)**<br>![B6 inverter (IGBT)](docs/examples/b6-inv-igbt.png) |
| **B6 inverter (MOSFET)**<br>![B6 inverter (MOSFET)](docs/examples/b6-inv-mosfet.png) | **B2 diode bridge**<br>![B2 diode bridge](docs/examples/b2.png) |
| **B2 diode bridge, diamond (diodes at 45°, kept as drawn)**<br>![B2 diode bridge, diamond (diodes at 45°, kept as drawn)](docs/examples/b2-diamond.png) | **3-level NPC (neutral point clamped)**<br>![3-level NPC (neutral point clamped)](docs/examples/npc.png) |
| **3-level T-type NPC**<br>![3-level T-type NPC](docs/examples/tnpc.png) | **Double pulse test (clamped inductive switching)**<br>![Double pulse test (clamped inductive switching)](docs/examples/dpt.png) |

## The drawings

The sheet's drawings that are not symbols, as the editor builds them (also made by `node tools/readme_pictures.js`):

**Lab equipment**

![Oscilloscopes, a signal generator, analysers, a source or load, a coaxial cable, a thermometer, a laptop and a server](docs/pictures/drawings-lab-equipment.png)

**Waveforms and plots**

![Square, sawtooth, triangle and sine waves, noise, axes and a B-H curve](docs/pictures/drawings-waveforms-and-plots.png)

**Hardware**

![Chips, transistor housings, power modules, heat sinks, PCBs, a capacitor, cores and toroids, motors and computer parts](docs/pictures/drawings-hardware.png)

**Energy and icons**

![A factory, wind turbines, a power line, PV, a car and its charger, a battery, houses and icons](docs/pictures/drawings-energy-and-icons.png)

**Ladder logic**

![Contacts and coils](docs/pictures/drawings-ladder-logic.png)

## The symbol library

The editor ships with a copy of the sheet. On start it asks GitHub whether `Inkscape_Symbols_All.svg` has changed
upstream. If it has, a banner offers to pull the new sheet; the editor then builds its palette and the examples from
it. The **Symbols** entry at the end of the status bar shows which sheet is in use. Pin positions that the editor
can't read from the drawings are corrected in `web/js/pinfix.js`.

Network use: GET requests to GitHub, for the symbol sheet and for this repository's latest release (at start, then
every hour by the installed editor's launcher and twice a day by the editor), and the release's files when a newer one
is installed. Nothing about your drawings is sent. Open the app with `?offline` to skip the editor's own requests.

A drawing file from someone else is safe to open: the editor keeps only plain drawing from it (shapes, text, colours
and pictures held in the file), never scripts, links or anything fetched from elsewhere.

## Development

There is no build step: `web/index.html` runs as it is, from `file://` or any static server.

```powershell
npm install                     # Playwright, for the tests
npm test                        # unit tests (Node)
npm run test:browser            # the editor in Edge, driven by mouse and keyboard
npm run serve                   # http://localhost:8765
python tools/update_sheet.py    # bundle the latest upstream sheet into web/vendor/sheet.js
python tools/make_release.py    # dist/: the zip, the setup exe (Windows) and SHA256SUMS.txt
node tools/readme_pictures.js   # the README's pictures (docs/), made by the editor in Edge
```

`web/check.html` lists every symbol with the pins the editor found, for review. See [RELEASING.md](RELEASING.md)
for how a release is made.

## Credits

The symbols and the example circuits are from
[upb-lea/Inkscape_electric_Symbols](https://github.com/upb-lea/Inkscape_electric_Symbols), published under CC0 1.0.
The Amca logos (`web/js/logos.js`) are Amca brand assets. The symbol sheet's licence does not cover them.
