# dhiyavaru

Tides and tidal currents for every island, lagoon and kandu in the Maldives, from the whole-Maldives Thetis model.
Tides (dhiyavaru) and currents (oivaru). Part of atholhu. Live (once uploaded) at https://zubba02.github.io/dhiyavaru-web/

Works by double-clicking index.html; no server needed.

## Files
- `index.html`: the page, in the Raalhu look (shares the light/dark setting with Raalhu)
- `img/`: Manrope font and the Imperial logo
- `dhiyavaru.js`: map, tide predictions, drift, plume and tide-gauge checks
- `tidecore.js`: astronomical arguments and nodal corrections
- `tide_data.js`: real tidal constants from the Thetis run on a 2.8 km national grid, plus 791 island outlines (GADM), reefs, 594 named islands (189 inhabited from atholhu + 405 resorts, industrial and uninhabited from the raalhu storm list), gauges and the gauge check
- `tiles/`: 550 m detail grids, one per atoll, loaded when someone zooms in or picks a place there
- `tide_lookup.js`: small helper other tools load to show "tide now" (atholhu. uses it)
- `build_data.py`: rebuilds tide_data.js and tiles/ from tide_constants.npz (see the top of the file)
- `gauge_validation.json`: the tide-gauge check (validate_gauges.py), shown in the Gauges tab

## Put it online
1. Create the repo `zubba02/dhiyavaru-web` on GitHub.
2. Upload these files to the repo root.
3. Settings → Pages → deploy from branch `main`, folder `/ (root)`.

## Links from other tools
`https://zubba02.github.io/dhiyavaru-web/?lat=1.834&lon=73.502&island=Fonadhoo&days=3`

To list dhiyavaru in another tool's atholhu. menu, add this entry to the TOOLS list in its `atholhu-suite-js` block:

    {"id": "dhiyavaru", "n": "dhiyavaru", "l": "Tides & currents", "c": "#0891b2", "u": "https://zubba02.github.io/dhiyavaru-web/"},

Shuaib Rasheed · part of atholhu.
Not for navigation or search and rescue.

## High water watch (hwatch.js)
A shared card showing the next 48 hours of tide (this site) with wave height (raalhu), shading hours when high tide (top quarter of the range) meets waves near their two-day peak (at least 0.8 m). Used in dhiyavaru's Tide tab, raalhu's forecast point panel (loaded from https://zubba02.github.io/dhiyavaru-web/hwatch.js) and the atholhu hub. `HWatch.render(el, {name, lat, lon, times?, hs?, base?})`. Indicative screening only, not a warning.

## Spring tide calendar
`TIDES.springs(lat, lon, days)` (tide_lookup.js) lists each fortnight's peak high tide for the next year, including the seasonal sea level; the five highest are flagged `top`. `HWatch.springs(el, {name, lat, lon})` draws the "Coming spring tides" card (next four, plus the year's highest dates). Shown in dhiyavaru's Tide tab and on atholhu.
