# Walking access

Open the tracker over HTTP/HTTPS, then choose **Walking access** above the map, **Explore station walking access** in a station profile, or **Explore mapped stop walking access** in an ART/BRT corridor profile.

Choose 5, 10 or 15 minutes and either 1.2 or 0.8 meters/second. Use a connected mapped station entrance, explicitly choose a nearby pedestrian path, or select a path on the walking map. **Avoid mapped stairs** removes mapped steps; it does not certify wheelchair or step-free access. The original station-radius filters and overview totals retain their existing meaning.

Blue paths show estimated walking time in five-minute bands. The legend shows only bands within the selected time limit. Hover over or tap a blue path for the estimated walking-time and walking-distance range from the selected start. Gray links are the other mapped pedestrian paths. The dashed comparison circle shows the maximum straight-line travel distance. No convex hull fills across unmapped crossings or barriers. Path lengths use geodesic distances, with local metric segment projections for point matching. OpenStreetMap paths connect at shared node IDs. Visually intersecting lines alone cannot establish a crossing. Partial final links are clipped to the remaining distance budget, and foot-specific one-way restrictions are respected.

Individual paths split at the 5- and 10-minute thresholds using the shortest network-arrival cost. The calculation handles approaches from both ends and a manually selected start inside a path, so a path's middle can have a different band from its endpoints. Speed and time changes recalculate the bands. Coloring leaves project-access calculations unchanged. Reachable-path GeoJSON includes band colors, estimated minimum/maximum walking times and distances, selected speed, and original source way/segment IDs.

Private/prohibited, conditional-access, construction and proposed links are excluded. Footways, pedestrian ways, paths and steps are included; cycleways/bridleways require explicit pedestrian permission. Street centerlines, including roads carrying a `sidewalk` attribute, are not converted into sidewalks or assumed crossings. Mapped access barriers are respected; unrecorded barriers, hours, signal waits, grades and temporary conditions remain unknown. Time is distance divided by the selected constant speed, without signal-delay or slope penalties.

## Saved coverage and provenance

Snapshots load on demand. Each approved planning reference has a matching local area in `walk-data/catalog.json`. References can share a snapshot. A snapshot may contain no usable path near the selected stop.

The station snapshots retain their existing data. Planning corridors use the [Georgia OpenStreetMap extract from Geofabrik](https://download.geofabrik.de/north-america/us/georgia.html) and separate agency inventories where the extract had no eligible starting path within 100 m.

The catalog records each file name, retrieval time and SHA-256 checksum. A retrieval date tells you when a file was obtained. It does not indicate field verification.

OpenStreetMap data is © OpenStreetMap contributors under [ODbL 1.0](https://www.openstreetmap.org/copyright). GeoJSON and shapefile exports identify the network actually used. Inventory exports carry the agency sidewalk ID.

Station/stop selection now loads saved files from the same website instead of making live Overpass requests. A six-entry network cache and shared concurrent requests avoid repeated downloads; switching locations has no artificial waiting period. **Reload walking data** rechecks the published catalog and snapshot files; it does not obtain newer OSM data or change genuine source dates. Missing snapshot files or insufficient mapping produce explicit unavailable/insufficient-coverage states, never a fabricated circle or a zero-access conclusion. Newly added station/stop locations outside saved coverage require a new prepared snapshot.

The optional DeKalb overlay remains a reference layer. Independent networks for specific stops use [DeKalb public sidewalk lines](https://www.arcgis.com/home/item.html?id=2bb7001523734166962db77d5da37347) under CC BY 4.0, the [City of Atlanta 2021 inventory](https://www.arcgis.com/home/item.html?id=1a196d7e40274adaac0e3ba74fc0d6a8) and [Clayton County SidewalksTND](https://www.arcgis.com/home/item.html?id=e0f7328312e942c187bcfa4630376808). These snapshots preserve endpoint coordinates and simplify intermediate vertices within 0.12 m. Only exactly shared endpoints connect. Networks from different sources stay separate.

## Project interpretation

Project pins within 30 m of a reachable path, and within the remaining walking budget including that connector, are **candidates for entrance/access review**. The final connector may cross a barrier or private land and is unverified. Their residential-unit total is a total for these candidates, not a confirmed accessible housing count. Other pins inside the comparison circle remain **access unresolved**; missing mapping does not prove inaccessibility. These totals use all published tracker projects independently of active map filters.

## ART/BRT stops

The estimator uses published planning references for six corridors and GTFS stops for Rapid A. Select a route and a stop. The nearest eligible mapped path within 100 m starts the estimate automatically. The offset from the stop to the path is unverified. Missing connections remain visible. **Limited coverage** means the longest reachable mapped distance is less than one quarter of the selected time and speed budget. This threshold is a display warning only.

### Limited walking estimates

At a route stop with limited reach, **Check nearby paths** highlights other mapped edges within 100 m. Selecting an edge explicitly runs a separate estimate from that point. The gap to the stop is excluded. **Use nearest path** restores the original estimate. Changing stops also clears the selection. Both exports record the start basis. No crossing or link between disconnected networks is inferred.

### Local bus comparison coverage

Project-to-stop comparisons also use saved sidewalk and crossing tiles, plus eligible agency inventories. Each calculation uses a single graph. A stop needs a sidewalk within 20 m. A project needs a path within 30 m or eligible parcel frontage. Coverage of a stop by a file alone cannot establish walkability.

Prepare comparison tiles with the same verified Georgia extract described below. Run `python scripts/build-walk-corridors.py STAGING --local NETWORK.json TILE_DIR` with the validated network file, then `node scripts/install-local-sidewalks.cjs TILE_DIR`. Append `--write` to the installer after validation. Run `node scripts/audit-local-stop-coverage.cjs NETWORK.json` to check every local route and `node scripts/audit-walk-coverage.cjs` for the station and corridor checks. The local audit counts unique stops system-wide and includes shared stops on each route. The tile installer verifies directed edges, lengths, sidewalk classifications and grade separation against the original graphs.

## Refreshing planning stops

Use a staging directory outside the website. Prepare `georgia.osm.pbf` and `source.json` with its source URL, retrieval time and SHA-256 in `url`, `retrieved_at` and `sha256`. With Python 3.11+ and osmium installed, run `python scripts/build-walk-corridors.py STAGING`.

For the three inventories, supply `dekalb-full.json`, `atlanta-full.json` and `clayton-full.json` in the same directory. Each file contains `source` (the ArcGIS layer URL), `retrieved_at` and `features` (WGS84 GeoJSON lines with original OBJECTID). Use DeKalb PlanimetricType Public Sidewalk, Atlanta SidewalkTypeCode 1 or 2 with positive SidewalkMaterialCode and ObservedConditionCode, and Clayton SidewalksTND. Include the classification fields used by the build script and cover a radius of at least 1,350 m around affected stops.

Run `node scripts/build-walk-inventories.cjs STAGING`, then `node scripts/install-walk-corridors.cjs STAGING` to validate. Append `--write` to the installer to update the local files. Test with `node --test tests/test-shared-schedules-walking.cjs`. Review any changed gaps against the agency map before updating the regression expectations.

## Original pilot checks (October 2026)

`node work/test-walk.cjs` runs 33 geometry, access, import, source-failure, concurrency, provenance, saved-file reload, time-band and export checks. `node work/check-walk-bands.cjs` checks 12 combinations of time/speed across three real station networks, including 25,844 colored features, for valid band bounds and preserved reachable coverage. Browser checks verified the 5/10/15-minute legend, slower-speed redraw, path details, exported band properties, and no horizontal overflow at a 390-pixel phone width. `node work/validate-walk-region.cjs` validates every candidate snapshot's checksum, builds all 106 real networks and confirms saved coverage for all 114 built-in reference locations before installing the candidate catalog. This import had zero uncovered locations and zero empty pedestrian graphs. It does not verify entrances, field conditions or full walking connectivity.

To rebuild saved coverage: run `node work/download-walk-region.cjs`, `node work/prepare-walk-origins.cjs`, then run `work/build-walk-region.py` with Python and the local `work/walk-python` Pyosmium dependency, and finally `node work/validate-walk-region.cjs`. The validator installs the candidate catalog only after all checks pass. Review source dates before publishing. `work/finalize-walk.cjs` belongs to the original three-area installation and is not the regional refresh command.

Real-browser checks covered the North Avenue entrance calculation (5 candidates versus 11 straight-line pins at 10 minutes in the then-current shared project data; 8 versus 16 at 15 minutes), Chamblee's missing entrance and manual path selection, the official county overlay, Campbellton's explicitly labeled Oakland City planning stop, time controls and a 390-pixel phone layout without horizontal overflow. Results can change with project data and the chosen entrance.

The saved-coverage fix was also checked in the browser at Midtown, Airport, Dunwoody, Decatur and the Campbellton Greenbriar planning reference. Mapped entrances produced walksheds at Midtown, Dunwoody and Decatur. Airport loaded its paths and calculated a walkshed after explicit path selection. Greenbriar loaded a sparse mapped network and correctly requested a start rather than inventing a boarding connection. Reload at Midtown preserved the genuine source date, with no browser console errors. All 27 walking checks and 71 existing local-bus/coordination regression checks passed. `node work/check-walk-coverage.cjs` loaded all 114 reference locations through the runtime loader with zero external requests.

## Local preview and publication

Start `node work/serve-walk.cjs`, then open `http://127.0.0.1:4191/`. Network requests and relative JSON files require HTTP/HTTPS; direct `file://` use is not supported by this pilot.

Release the current runtime files, including the complete `walk-data/` directory, with the updated catalog. This change requires no Supabase migration.
