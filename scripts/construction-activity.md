# Construction activity pilot

The pilot checks for dated public notices on a small set of infrastructure projects. A road name can match several jobs. A planned closure can be cancelled or moved. Treat the results as leads for an administrator to verify.

## Seven successful mornings

Run `node scripts/construction-trial.cjs` for status. The [morning scan](morning-review.md) runs at 7 am Eastern with an 11 am recovery check. Only a complete scan followed by a verified private import counts toward seven distinct mornings. Permit feeds remain in source health and cannot justify active construction.

The local ledger counts repeated matches separately from reminders to check traffic access or project completion. The shared queues preserve prior decisions. Approval and public map publication are separate administrator actions.

## Reviewing related discoveries

The New infrastructure screen groups filtered findings by agency and jurisdiction. It uses an explicit project ID where available, then a declared street or exact title. Expand a group to inspect individual source records. The optional purple overlay shows other mapped records for context. It cannot change the editable geometry or submit other decisions. Each record retains its own approval, version, source and publication state.

## Reviewing the shared queues

1. Run `node scripts/check-construction-activity.cjs` from the Tracker checkout. It reads public inventories, transit data, public advisories and RSS. The command writes private reports under `work/infrastructure-refresh/activity/` and `work/infrastructure-refresh/discovery/`. Use `--activity-only` for a run that leaves the discovery inbox unchanged. The existing activity check runs both by default.
2. After a successful sync, sign in to the Tracker on GitHub Pages or the [local preview](http://127.0.0.1:4219/). Go to **Admin → Review → New infrastructure** or **Construction activity**. Refresh the report to pick up new findings.
3. Read the notice. Match the agency ID, street, direction, exact limits, work type and dates. Locate the two ends of the work by clicking twice on the same blue line in the review card. Check the orange highlight. A point, an area or two disconnected pieces cannot establish a continuous work zone.
4. Select **Scheduled** for a published work window. Use **Active work** only when a recent source explicitly confirms work underway. A permit or the passage of a start date cannot confirm that. Supply the verified evidence and dates, including the recheck date. Approval applies to that segment. The parent project retains its published phase and schedule.
5. Reject a false match. Defer unresolved evidence for up to 30 days. Open **All findings** to revisit a decision. A rejection or deferral withdraws any approval on that finding. Repeated imports preserve decisions for identical evidence.
6. After a separate publication decision, inspect **Public infrastructure**, **Local bus construction impacts** and **Capital construction impacts**. Solid teal indicates reviewed active work and dashed orange indicates scheduled work. The rest of the alignment fades on the infrastructure map. During a reviewed window the impact tools screen only reviewed limits on that project. When no current segment is available the standard project-level screen applies. Proximity does not establish a service disruption.

The shared deployment reads and saves administrator decisions in Supabase. Scanner reports and local caches stay out of the GitHub checkout’s published files. Refresh **Admin → Data & map → Source health** to compare the current map feeds with the last synced discovery and activity checks.

## Checking road access and project progress

The local **Construction activity** queue shows traffic access and project status separately. Search for **Reopening**, **Closure extended**, **Check project finish** or **Project completion** to find related updates. Read the dated notice and verify the street, limits, direction and affected lanes. A reopened road may still have sidewalk work or intermittent lane restrictions. A completed project can have an outstanding closure check.

The scanner prioritizes starts in the next 30 days, due rechecks and the final seven days of a published or reviewed window. It checks for delays, field activity, extensions, changes to traffic access and explicit project completion. The last possible day of a month or year is used for scheduling a check. The original date precision stays visible. The scanner also follows recent closure notices for up to 30 days after their end, even if the feed drops the original notice. The next scan after a window ends prioritizes a check for confirmation. If a linked confirmation is missing, the queue flags the date for verification. A recheck or elapsed estimate alone cannot establish any change.

**Review only** cards have no approval action. Choose **Mark reviewed** to acknowledge the update, **Defer for recheck** to revisit it, or **Reject finding** for a false match. These actions leave the original project and any separately approved segment untouched. A new source statement can create another finding. Only the normal infrastructure review can change the project phase. Use the existing activity approval workflow for independently verified active or scheduled work limits.

## Coverage and timing

The 30-project daily budget favors due rechecks, agency IDs, current and upcoming construction dates, local bus routes, stops, Safe Routes to Transit sites and capital corridors. Cadence determines eligibility within that budget. The scan allows new evidence to bypass the usual waiting period. Unchecked projects rotate through the available slots. The pilot inventories cover GDOT, Atlanta DOT, Fulton TSPLOST, DeKalb and Sandy Springs. The Atlanta inventory and some schedules use the Tracker's reviewed snapshots. Coverage is limited to the available feeds and their published history.

| Timing | Eligible again |
| --- | --- |
| Reported construction, estimated current window, start in 0–30 days | 1 day |
| Starts in 31–90 days | 4 days |
| Overdue, conflicting or missing timing | 7 days |
| Starts in 91–180 days | 14 days |
| Later work | 30 days |

The report lists the selected projects, priority, proximity counts, source coverage and unverified findings. The scanner reads GDOT notices, Atlanta DOT and Atlanta Watershed advisories, DeKalb and Fulton news, Rough Draft Atlanta, ASTRA Group and Brasfield & Gorrie. To add vetted RSS publishers, place an array of objects with `publisher`, HTTPS `url` and `kind` (`news` or `contractor`) in `publishers.json` in the pilot directory. These are corroboration leads. A separate dated source is required to approve weak or ambiguous matches.

An incomplete scan reports errors, preserves the last complete report and leaves check history unchanged. A failed scan with no usable inputs retains the prior report. Inspect the timestamp. An empty inbox does not establish that there is no work.

Active approval requires evidence from the last 14 days and recheck within seven days. Scheduled approval requires evidence from the last 90 days, a start no more than 90 days away and recheck within 14 days. Approval expires at the earlier of the recheck date or the day after the work ends, in Atlanta time. Geometry changes and ambiguous IDs block reuse. The pilot reads the latest report per day for seven days and preserves decisions separately.

## Shared rollout

Shared activity is disabled by default. The local pilot runs without a production migration. A future rollout requires the reviewed migration `20261221012513_segment_activity_review.sql` and explicit `activityEnabled: true` in the shared Supabase config. Test admin privileges and the public projection on staging first. Shared import accepts scanner findings only. Local approvals are never uploaded by the scanner. The public projection excludes review excerpts and administrator identities.

## Project discovery and source health

Open **Admin → Review → New infrastructure** in the [local pilot](http://127.0.0.1:4219/). **Construction activity** checks projects already in the inventory. The local server checks the administrator session on every request. The public static site cannot serve the private reports.

1. Filter by source or street. Check the linked agency material, any possible matches and the project phase. A proposed sidewalk or a budget line alone cannot establish active construction.
2. Select **Review on map**. Gray geometry provides context. Click along confirmed work limits to trace a continuous blue line, drag a point to adjust it or paste latitude and longitude pairs. Select **Use source line** only after checking the limits. A city project outline cannot be adopted as a work zone. For a point, verify its exact location. Leave uncertain dates blank.
3. Select **Mark duplicate**, **Reject**, **Defer** or **Approve for local map**. Approval requires the location, source, work type, duplicate check and a recheck within 30 days. Open an approved record to edit it. A changed source or new possible match reopens review. Missing records stay out of the preview.
4. Approval adds the reviewed location to the local admin preview and local impact screens. Work dates remain estimates. Open **Public infrastructure** and select **Reviewed discoveries · local** to isolate approved items. Load the inbox or **Source health** to restore local decisions. Signing out clears the preview. **All published records** excludes these local rows. A current map or analysis export can include reviewed geometry visible in that local view.

Use **Admin → Data & map → Source health** to check feed availability, saved copies, missing dates, possible overlaps and the latest local scan. **Refresh sources** reloads the map feeds and reads the latest saved pilot reports. It does not run the daily scanner. A missing source may leave gaps. Counts for individual feeds precede reconciliation.

The scanner reads selected agency announcements, hours, dates, work limits and supporting material. PDF text extraction needs Python and pypdf. Set `TRACKER_PYTHON` to the interpreter if needed. The reader limits each article to two same-site PDFs, 48 MB each and the first 25 pages. Check maps, scans, external documents and incomplete extractions manually. RSS summaries supply leads only.

## Finding a project on the review map

Use the **Location** filter in **New infrastructure**. The review map opens at the most specific location the current evidence supports.

| Label | What to check |
| --- | --- |
| GIS available | Gray shows agency geometry. For a single continuous line, choose **Use source line**. A polygon or multiple sections need a more specific review. |
| Suggested alignment | A dashed orange centerline follows one street between the named intersections. Check both ends and the side of the road. Choose **Use suggested line** to create an editable blue draft. |
| Location needed | The map can show a street, intersection, address block or related project area. If it can only find the city or county, it says so. Verify the location before drawing, or defer. |

The scanner caches [2025 Census TIGER/Line edges](https://www2.census.gov/geo/tiger/TIGER2025/EDGES/) for Clayton, DeKalb and Fulton. Matching uses the local road files and the Tracker’s city boundaries. No individual project queries go to an external address service. Only one continuous route along the named road between unique junctions can produce a line. An address that falls on a conflicting block, ambiguous limits, gaps or a loop preclude a suggestion. Road centerlines do not establish which sidewalk, lane or utility is affected.

The normal discovery scan prepares these hints automatically. Run `node scripts/discovery-locations.cjs` to rebuild them for an existing local inbox. The private `locations.json` file is separate from review decisions. Old suggestions are ignored when the evidence or report changes. Manual review remains available if the reference data is unavailable. A suggestion is excluded from the impact tools until the reviewer verifies and approves a location.

## Pilot review on December 21, 2026

The sample covered 30 projects. Four [GDOT notices](https://www.dot.ga.gov/GDOT/Pages/WeekendLaneClosures.aspx) matched project numbers M006738, M006907, M006585 and 0001757. The windows ended on the morning of December 21. Do not extend them without new evidence. The [Rochelle Drive notice](https://dekalbcountyga.gov/news/2026-12-09/rochelle-drive-water-main-replacement-project-begins-dec-16) describes a December 16 start and completion expected in June 2027. Its map needs review before identifying the affected segment. All five remain unapproved. Repeated same-day checks do not finish the seven-morning pilot.

The discovery scan found 240 leads across sources. Of those, 190 are proposed sidewalk segments in Brookhaven. Project outlines, individual segments and web pages can describe the same work. These counts cannot establish the number of distinct projects. Check availability, repeated matches, false positives and expired windows on subsequent mornings before considering a shared rollout.
