# Releasing

A release is a tag. Pushing `vX.Y.Z` runs `.github/workflows/release.yml`, which:

1. builds `SchematicEditor-X.Y.Z.zip` and `SHA256SUMS.txt` with `tools/make_release.py`, and stops if the tag is not
   `v` plus the version in `web/version.js`;
2. runs the unit tests and the browser tests (Edge on a Windows runner);
3. publishes a GitHub release with the two files, marked **latest**.

Installed editors check the latest release each time they start. When it is newer than theirs, they download it,
check its hash against `SHA256SUMS.txt`, and install it. The installed copy keeps its previous version in `app.prev`.

## Steps

1. Set the version in `web/version.js` (`window.SE_VERSION = 'X.Y.Z'`).
2. Run the tests locally:

   ```powershell
   npm test
   ```

   ```powershell
   npm run test:browser
   ```

3. Commit and push to `main`. The `tests` workflow runs the same tests.
4. Tag the commit and push the tag:

   ```powershell
   git tag vX.Y.Z
   ```

   ```powershell
   git push origin vX.Y.Z
   ```

5. When the workflow has finished, check the release page. It should list the zip and `SHA256SUMS.txt`, and the notes
   are generated from the commits.

To try a release before tagging, build it locally. It writes into `dist/`, which git ignores. Then install it to a
scratch folder:

```powershell
python tools/make_release.py
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File dist\x\installer\install.ps1 -Root $env:TEMP\se-try -NoShortcuts -NoLaunch
```

(Unzip `dist\SchematicEditor-X.Y.Z.zip` into `dist\x` first. `-NoShortcuts` leaves the Start menu and Settings >
Apps alone.)

## Updating the bundled symbol sheet

The editor can pull a newer sheet by itself. Updating the bundled copy is what new installs start from:

```powershell
python tools/update_sheet.py
```

Then run both test suites. The browser tests check that every example in the sheet still converts and still connects.
If upstream moved an example, adjust its caption and box in `web/js/examples.js` (`TABLE`). If a new symbol's pins
come out wrong in `web/check.html`, add a correction to `web/js/pinfix.js`.
