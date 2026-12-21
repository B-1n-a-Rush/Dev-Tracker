# Construction activity pilot

The pilot checks for dated public notices on a small set of infrastructure projects. A road name can match several jobs. A planned closure can be cancelled or moved. Treat the results as leads for an administrator to verify.

## Using the local pilot

1. Run `node scripts/check-construction-activity.cjs` from the Tracker checkout. It reads public inventories, transit data, public advisories and RSS. The command writes only to `work/infrastructure-refresh/activity/`.
2. Run `node scripts/serve-activity-pilot.cjs` and visit [the loopback preview](http://127.0.0.1:4219/). Sign in with a Tracker administrator account. Go to **Admin → Construction activity** under **Review**. Refresh the queue after each scan. The preview server checks the admin session before reading findings or saving decisions.
3. Read the notice. Match the agency ID, street, direction, exact limits, work type and dates. Locate the two ends of the work by clicking twice on the same blue line in the review card. Check the orange highlight. A point, an area or two disconnected pieces cannot establish a continuous work zone.
4. Select **Scheduled** for a published work window. Use **Active work** only when a recent source explicitly confirms work underway. A permit or the passage of a start date cannot confirm that. Supply the verified evidence and dates, including the recheck date. Approval applies to that segment. The parent project retains its published phase and schedule.
5. Reject a false match. Defer unresolved evidence for up to 30 days. Open **All findings** to revisit a decision. A rejection or deferral withdraws any approval on that finding. Repeated imports preserve decisions for identical evidence.
6. Inspect **Public infrastructure**, **Local bus construction impacts** and **Capital construction impacts**. Solid teal indicates reviewed active work and dashed orange indicates scheduled work. The rest of the alignment fades on the infrastructure map. During a reviewed window the impact tools screen only reviewed limits on that project. When no current segment is available the standard project-level screen applies. Proximity does not establish a service disruption.

Local decisions persist in the ignored pilot directory. They are applied to the local map after opening Construction activity and cleared from the preview on sign-out. This does not change the behavior of unrelated Tracker controls, which can still use the shared backend. The ordinary static preview can open a JSON report manually on loopback. Decisions there last only for that tab.

## Coverage and timing

The 30-project daily budget favors due rechecks, agency IDs, current and upcoming construction dates, local bus routes, stops, Safe Routes to Transit sites and capital corridors. Cadence determines eligibility within that budget. The scan allows new evidence to bypass the usual waiting period. Unchecked projects rotate through the available slots. The four pilot inventories are GDOT, Atlanta DOT, Fulton TSPLOST and DeKalb. The Atlanta inventory and some schedules use the Tracker's reviewed snapshots. Coverage is limited to the available feeds and their published history.

| Timing | Eligible again |
| --- | --- |
| Reported construction, estimated current window, start in 0–30 days | 1 day |
| Starts in 31–90 days | 4 days |
| Overdue, conflicting or missing timing | 7 days |
| Starts in 91–180 days | 14 days |
| Later work | 30 days |

The report lists the selected projects, priority, proximity counts, source coverage and unverified findings. The scanner reads GDOT notices, Atlanta DOT advisories, DeKalb and Fulton news, Rough Draft Atlanta, ASTRA Group and Brasfield & Gorrie. To add vetted RSS publishers, place an array of objects with `publisher`, HTTPS `url` and `kind` (`news` or `contractor`) in `publishers.json` in the pilot directory. These are corroboration leads. A separate dated source is required to approve weak or ambiguous matches.

An incomplete scan reports errors, preserves the last complete report and leaves check history unchanged. A failed scan with no usable inputs retains the prior report. Inspect the timestamp. An empty inbox does not establish that there is no work.

Active approval requires evidence from the last 14 days and recheck within seven days. Scheduled approval requires evidence from the last 90 days, a start no more than 90 days away and recheck within 14 days. Approval expires at the earlier of the recheck date or the day after the work ends, in Atlanta time. Geometry changes and ambiguous IDs block reuse. The pilot reads the latest report per day for seven days and preserves decisions separately.

## Shared rollout

Shared activity is disabled by default. The local pilot runs without a production migration. A future rollout requires the reviewed migration `20261221012513_segment_activity_review.sql` and explicit `activityEnabled: true` in the shared Supabase config. Test admin privileges and the public projection on staging first. Shared import accepts scanner findings only. Local approvals are never uploaded by the scanner. The public projection excludes review excerpts and administrator identities.
