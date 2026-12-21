# Parcel profiles and infrastructure coordination

## Reading construction schedules

The date counts split mapped results into projects with both dates, start only, finish only, neither, or invalid dates. Select a count to filter the map and select it again to clear that filter. The same choices appear under Timing in Local bus construction impacts and in the Capital construction impacts filter. Agency-specific field meanings and reviewed overrides apply before counting. Permit windows are counted separately.

Overdue finishes are a subset of the results. A past finish prompts verification and never changes the published phase. Choose a valid comparison window before reading the overlap count. Staff can open the current timing issues in Infrastructure Review, filter by transit proximity, and clear the map selection to return to the full queue. Possible duplicates remain outside the review count pending reconciliation.

## Public source recovery

The Tracker retries failed agency downloads once and saves complete public results by source in this browser. Staff edits and the separately reviewed Atlanta inventory stay outside that cache. During a failure the Tracker names the source and shows the saved date. Saved results do not replace Following comparisons or shared bus findings.

For first visits during an outage, ship `trackside-infrastructure-cache.js` and `trackside-fulton-snapshot.json` with the app. Rebuild the snapshot with `scripts/build-fulton-fallback.cjs` from a paired Fulton County project and point download and its actual capture time. Rows without a reliable location stay in the inventory and out of proximity counts.

Implemented locally October 23–24, 2026. Phase 2 connects Fulton and Clayton programs; the ARC expansion adds MTP/TIP planning records only for Atlanta, Fulton, DeKalb and Clayton. GitHub Pages is unchanged until this build is published.

## Parcel profiles

Open **Map layers → Tax parcels**, zoom to level 16 or closer, and click a parcel. The right-hand overview shows available owner, address, acreage, valuation, zoning, existing units and property links. **All published fields** retains jurisdiction-specific details.

County tax polygons supply Fulton, DeKalb and Clayton coverage. Atlanta's official zoning, overlay, historic-district and future-land-use layers enrich the clicked point; a parcel can cross multiple districts. Atlanta's tax layer is a fallback. The old ACD_Parcels planning/design-area layer is not used as tax parcels. Identical condominium footprints have a tax-record selector.

Parcel data is read-only. Existing administrator parcel selection still attaches IDs and geometry through the existing project-editing workflow. Tax-record units and values are separate from proposed development counts. Source tax years and update dates are not invented; retrieval time is separate.

## Atlanta utility permits

The [Atlanta utility permit layer](https://dpwgis.atlantaga.gov/hostingserver/rest/services/Utility_Permit_Present_and_Future_new/MapServer/0) supplies approved and current permits within the City of Atlanta. The layer requests selected work and location fields, excluding applicant contacts. Each permit number counts once. Separate street segments stay separate. A permit can overlap a capital project and does not establish a separate capital investment.

- In **Layers**, turn on **Public infrastructure projects** and use **Include Atlanta utility permits** to control this map overlay. Purple dashes show permitted segments. **Current map view** respects the toggle.
- In **Public infrastructure** or either construction impact tool, select **Utility work permits** or choose **Current utility permit window** or **Upcoming utility permit window**. The impact tools screen independently of the main map toggle.
- Windows include both endpoints in Atlanta time. Permits can overlap other work. Check crew activity, restrictions and stop access before making a service decision. The confirmed and estimated construction filters stay separate.
- Refreshing reads the rolling city feed. The source monitor checks availability. Routine permit turnover is excluded from capital project review and Following. Expiration does not establish completion.

## Infrastructure controls

Open **Map layers → Infrastructure → Browse & coordinate**.

Select a MARTA rail, BRT, ART or LRT alignment and screening distance (100 feet to one-half mile). Filter by jurisdiction, municipality, project type and source/program. Enter a construction-phase or study window; reference dates stay in this browser session and are not official MARTA schedules.

Mapped projects show published phases, possible overlap, dates outside your window, or unknown/invalid schedules. Click for costs/budgets, contractors, limits, programs, update dates, warnings, raw source fields and direct source links.

**Unmapped / area-wide records** are separate. They are not plotted or counted in route proximity/overlap totals. Jurisdiction, municipality, category, completion and source filters apply; route and overlap filters do not. Such work may still require agency coordination.

**Export comparison CSV** exports mapped matches. **Export unmapped CSV** exports the separate inventory. **Export duplicate candidates** exports uncertain ARC matches separately. Exports include official ARC/GDOT IDs, ARC status and fact-sheet links where available, source URLs, geometry basis, update/retrieval dates, comparison parameters and screening limitations. Formula-leading values are neutralized.

## Schedule checks and review priority

Public infrastructure, Local bus construction impacts and Capital construction impacts use the same construction outlook. A published construction phase or confirmed start can establish current work. Only estimates in effect appear in the estimated window group. A finish is overdue after the last day of the published day, month or year in Atlanta. Overdue work stays open until completion is verified. Conflicting completion evidence and inconsistent dates have separate filters under timing review. Missing dates, program years, general project dates and resurfacing activities alone cannot establish a construction window.

In **Admin → Infrastructure Review**, the default queue contains saved source findings. Select **Schedule checks** to inspect the current inventory separately. The counts reflect the active agency, search and proximity filters. Each unresolved project appears once after identity reconciliation. Possible duplicates stay separate. A project with no mapped location can still be opened and reviewed. A saved decision stays intact when a current schedule check remains visible.

- Timing findings near transit sort first. The review uses the active local network, its related stops, published SR2T locations and published capital project alignments. The fixed screening distance is 250 feet. The queue considers the number of matching transit categories, gives extra weight to SR2T sites and favors mapped alignments over representative points on ties. A proximity match alone cannot establish a service impact.
- The source checker re-evaluates existing dates on each successful capture. It can flag a missed finish without a new source edit. A repeated check with unchanged evidence does not generate a second finding. Failed feeds keep their previous record baseline.
- Source checks compare individual feeds before the map combines shared identifiers and applies reviewed dates. Source finding counts and current project counts can differ. No schedule check automatically publishes a date, changes a phase or records a review decision.

## Connected coverage

| Jurisdiction | Programs | Limits |
| --- | --- | --- |
| Atlanta | Capital-delivery projects | Anticipated construction dates; not all infrastructure or utility programs |
| DeKalb | SPLOST transportation; watershed water/sewer points and lines | SPLOST dates are project schedules, not necessarily construction; utility finishes are often missing |
| Fulton | Municipal TSPLOST outside Atlanta | Official details joined to representative points, not full alignments |
| Clayton | SPLOST road centerlines; county-published GDOT project lines; 2026 milling/resurfacing | Old phases/estimates need confirmation; start dates generally missing; activity dates are not construction windows |
| ARC MTP/TIP | Projects whose county/city fields include Atlanta, Fulton, DeKalb or Clayton | Cross-county extents retained; polygons are planning areas; Programmed is not construction; no construction dates supplied |
| GDOT | [GeoPI](https://www.dot.ga.gov/applications/geopi/Pages/Search.aspx) projects in Fulton, DeKalb and Clayton | The GIS layer supplies alignments and phase. Individual project pages supply construction dates when available. |

This is a connected-program inventory, **not every planned/programmed project**. Dedicated Fulton and Clayton utility capital-project feeds, additional municipal programs and agency-verified MARTA phase schedules remain future work.

### Fulton

- Explorer records: https://data.fultoncountyga.gov/resource/wab3-52sv.json
- Location points: https://data.fultoncountyga.gov/resource/bcjt-asar.json
- Explorer: https://tsplost.fultoncountyga.gov/projects
- Project details and location datasets have different update vintages.
- Joins use normalized official project IDs, never guessed names.
- Missing/ambiguous IDs, invalid coordinates, unmatched IDs and citywide/program-wide pins remain unmapped.
- Repeated points are grouped. Multiple distinct official locations remain representative points, not inferred linework.
- Point screening can miss a long project whose alignment passes nearby. Warnings appear in the panel, details and exports.
- Fulton location-data attribution and CC BY 4.0 license appear under Sources & coverage.
- A location-feed outage preserves the project inventory as unmapped with a visible warning.

### Clayton

- SPLOST centerlines: https://gis.claytoncountyga.gov/server/rest/services/Transportation/Transportation_Improvement_Projects/MapServer/18
- County GDOT lines: https://gis.claytoncountyga.gov/server/rest/services/Transportation/Transportation_Improvement_Projects/MapServer/24
- 2026 resurfacing: https://services5.arcgis.com/m528W8U8YDYeMPrQ/arcgis/rest/services/2026_SPLOST_Milling_and_Resurfacing/FeatureServer/0
- CAD components and marker copies are not counted as separate projects.
- Design remains design even when broad Status says In Progress.
- Actual completion is distinguished from estimated completion; starts are not fabricated.
- Resurfacing program years and activity dates are not converted into full construction intervals.
- The county-linked “2026 Resurfacing Status Map” currently references 2025 web-map layers. Trackside connects the separately verified official 2026 service and links directly to its item.

### GDOT GeoPI

Select **GDOT · GeoPI projects** under **Source / program** in Public infrastructure. The [GDOT project layer](https://enterprisegis.dot.ga.gov/hosting/rest/services/GeoPI/GEOPI_APP/MapServer/0) supplies alignments for work in the Construction Work Program and Under Construction. Multi-county projects keep their published extent. County center placeholders and invalid lines are excluded. Study, scoping and right-of-way records stay out of construction impact screening.

- Each GDOT project identification number (PI) contributes one project, even when its geometry consists of several disconnected pieces. GeoPI update dates describe the feed or record. Only reported construction status or independently verified dates establish work timing.
- The Tracker reconciles local and ARC records first. A unique PI with compatible phases and nearby geometry links the state record to the existing project ID. Local schedules and completed records take precedence. For active ARC and Clayton GDOT references the state alignment and phase take precedence, with the earlier source available for comparison.
- Use **Possible duplicate projects** for ambiguous identifiers, conflicting project phases or similar nearby names. These candidates stay out of the default map, impact findings, Following and published shapefile totals. Explicitly including possible duplicates allows comparison on the filtered map and in its exports.
- GeoPI is the data source. Funding comes from the GIS funding category when available. A category alone does not establish how much funding is committed.
- The Tracker matches GeoPI project pages by PI. Both construction impacts tools use notice to proceed as the earliest screening date. It authorizes work without confirming activity on site. Scheduled completion is an estimate. Reported work completion and progress are separate. A single current or future construction program year may appear on the timeline for planning but cannot create a construction overlap.
- Run `node scripts/refresh-gdot-schedules.cjs` to refresh the local `trackside-gdot-schedules.js` snapshot alone. The normal `node scripts/check-all-infrastructure-sources.cjs` check also refreshes it. Checks reuse project pages for up to 18 hours and mark retained dates after individual page failures. The website receives the snapshot with the next published build.
- The first check establishes a baseline and flags overdue estimates, inconsistent dates and completed work still in the active GIS feed. Later checks also compare dates, program years and review flags by PI. Use the normal infrastructure review import to bring the generated changes into the admin queue.

### ARC MTP/TIP expansion

- Live layer: https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services/ARC_MTP/FeatureServer/2
- User-referenced map: https://experience.arcgis.com/experience/0e308ec9423e4a52bd527f7b83acdf85/
- Both a server query and exact client-side county/city membership validation restrict coverage. Unrelated regional records, including the map-selected Spalding project SP-067A, are excluded.
- Cross-county projects touching an eligible jurisdiction retain their full published extent. Their polygons are not clipped or presented as precise construction footprints.
- ART/BRT/LRT alignments (including streetcar/light rail) from infrastructure feeds are excluded before deduplication, rendering, totals and exports. Trackside route shapefiles remain the map authority for these modes. Incidental route mentions in roadwork descriptions/limits do not remove a road project; separate facilities and station upgrades remain infrastructure. The rule also applies when optional completed, long-range and duplicate filters are enabled. Sources & coverage reports excluded counts.
- Programmed projects are shown by default. **Include ARC long-range projects** and **Include completed / closeout projects** are separate optional controls. Unknown schedules remain unknown when comparing dates.
- Cards and details distinguish ARC programming status from the local construction phase. Details include sponsor, limits, ARC/GDOT identifiers, raw fields, record links, and published fact-sheet links.
- An unambiguous explicit ARC ID or unique GDOT PI can link an ARC record to one local project. Conflicting explicit phases, distant geometries, shared PI scopes and multiple local matches are held for comparison. Generic inventory IDs are never treated as ARC/GDOT IDs.
- Linked records retain local phase, dates and geometry, count once, and remain discoverable through the ARC source filter. When the local record has no usable location, its ARC planning polygon is explicitly labeled as the geometry basis.
- Similar names and nearby geometry create **possible duplicate** candidates rather than automatic merges. These stay out of map totals and comparison CSV by default. Open **Possible duplicate ARC projects** to compare sources or export candidates; explicit inclusion warns that totals may overlap.
- October 24 live result after the shapefile-authority filter: 220 in-scope ARC records retrieved; 25 rapid-transit alignments excluded, including Southlake AR-455 and CL-354. The 195 retained records include 111 Programmed, 40 Long Range and 44 Completed. Three linked by official identifiers; 17 held as possible duplicates; 175 additional ARC records across all statuses. Default ARC-filtered mapped results: 101, including eligible linked local records. Counts can change on refresh.
- This connects ARC records live for display and screening; it does not create development projects or persist duplicate-review decisions.

## Data quality and safety

Local planar proximity includes segment-crossing checks. It is coordination screening, not survey work, design clearance, construction footprints, walking access or confirmation of a conflict. “No matching projects” does not prove no work is planned.

Year/month precision is preserved. Ambiguous or invalid dates remain unknown. Durations do not fabricate finishes. Passed finish dates for noncompleted work, and project/location updates over a year old, are flagged. Retrieval is not agency verification. Refresh reloads data; no background schedule is introduced.

No Supabase schema, public projects, route records, permissions or public news are modified. Source strings render as text, not executable markup. No private credentials or new service keys are required.

## Verification and deployment

Run from the build folder:

    node work/test-land.cjs
    node work/test-land-arc.cjs
    node work/check-land-live.cjs
    node work/check-land-phase2.cjs
    node --check outputs/trackside-land-core.js
    node --check outputs/trackside-land.js

All 27 offline regression tests pass: 12 existing parcel/infrastructure tests plus 15 ARC tests. Coverage includes strict jurisdiction scope, phase/date separation, official-ID joins, ambiguous phases/scopes, possible-duplicate inclusion, source filters, ARC detail links, outages, formula-safe CSV exports, rapid-transit exclusions across optional filters, retained station/facility projects and preserved uploaded route choices.

The original nine live public-service checks pass. The expanded Phase 2 check exercises all ten actual infrastructure adapters against full live feeds, renders results in an offline DOM fixture, tests jurisdiction/status/duplicate filters and verifies cross-origin permission for https://b-1n-a-rush.github.io (24 GET requests on October 24). On October 23, new feeds returned 716 Fulton records (426 with usable representative points), 16 Clayton SPLOST road projects, 2 county-published GDOT projects and 40 resurfacing segments. Counts include completed records and can change.

These are not real-browser visual checks. A standard HTTP preview was unreachable from this session. Direct local-file browser automation was previously blocked by URL policy. Visual verification remains required on the user's computer.

Publish index.html plus trackside-land-core.js, trackside-land.js and trackside-land.css together. Preserve existing supabase-config.js, supabase-data.js and route-file-parser.js. Assets use relative paths and matching 20261024-infra-routes version suffixes for GitHub Pages cache refresh. No upload has been performed in this phase.

## Local infrastructure pilot · December 2026

Use **Coordinate → Public infrastructure** to filter by **Traffic control permits** or choose either Sandy Springs source. The map toggle for Atlanta permits controls utility and traffic records together. A current permit means a permitted window. Confirm restrictions with the issuing agency. See the [pilot guide](scripts/construction-activity.md) for review, drawing and source health.

| Source | Treatment |
| --- | --- |
| [Atlanta traffic control permits](https://atldot.atlantaga.gov/resources-2/peach-portal/) | Group approved street segments by permit. Keep disjoint sections separate and reject conflicting windows. Check the linked record for restrictions by segment. |
| [Sandy Springs capital projects](https://gis2.sandyspringsga.gov/arcgis/rest/services/OpenData/CityImprovementProjects_CS/MapServer) | Match by capital number and location name. Prefer a line to a representative point. Fiscal and completion years do not establish construction dates. |
| [Atlanta Watershed projects](https://atlantawatershed.org/currentprojects/) and [traffic advisories](https://atlantawatershed.org/traffic-advisories/) | Review projects and recent notices before adding work limits. |
| [Fulton water and sewer](https://www.fultoncountyga.gov/inside-fulton-county/fulton-county-initiatives/infrastructure-for-all/water-projects) and [Clayton PipeFix](https://www.ccwa.us/254/Project-Pipefix) | Scan agency pages. Ten additional planning leads were manually indexed from [Fulton table 6-1](https://fultoncountyga.gov/-/media/Forms/Public-Works-Forms/Fulton-County-Master-Plan_rev3.pdf#page=85) and [Clayton line RE180](https://www.ccwa.us/DocumentCenter/View/622/ACFR-2025#page=29). Recheck those editions manually. |
| [Brookhaven projects](https://www.brookhavenga.gov/493/Capital-Projects), [project areas](https://maps.brookhavenga.gov/arcgis/rest/services/PublicWorks/CIP_Assets/MapServer/27) and [proposed sidewalks](https://maps.brookhavenga.gov/arcgis/rest/services/PublicWorks/Transportation/MapServer/10) | Check city pages against the geometry. Verify phase and limits. Some dates are old. Avoid inferring work on every street inside the outline. |

## Research backlog

- [Georgia 511 event API](https://511ga.org/help/endpoint/event) requires a developer key. Consider a temporary layer with event ID, direction, lanes, start, end, last update and published geometry. Match projects only after verifying location and timing. Keep any key on the server. No live integration has been enabled.

- Georgia Power [transmission projects](https://www.georgiapower.com/about/grid-reliability/grid-improvements/grid-projects/transmission-projects.html#project-list). Before adding any layer, look for similar sources across the MARTA service area. Check for downloadable GIS or route maps, reuse terms, dates, construction status and street-level limits. Compare against Atlanta permits and distinguish proposed corridors from active work. No transmission import is enabled.
