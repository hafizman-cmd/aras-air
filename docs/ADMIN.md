# Admin access

For provider setup and migration prerequisites see [Supabase](SUPABASE.md).

Set `ADMIN_PASSWORD` to a unique password of at least 16 characters. In production, also set the server-only `ADMIN_SESSION_SECRET` to 64 hexadecimal characters generated with `openssl rand -hex 32`. Use the same secret across all instances serving the deployment. Production admin access requires HTTPS and a valid signing secret. Local development can leave the secret blank to use the admin password for signing. A malformed secret disables admin access in any environment.

Restart or redeploy after changing either setting, then open `/admin` and sign in again. Signed sessions last eight hours across instances and restarts. Changing either credential invalidates existing sessions. Signing out clears the cookie in the current browser.

Before deploying, apply the [report moderation and admin sign-in migration](../supabase/migrations/20261227000200_harden_report_moderation_and_admin_login.sql). Production sign-in requires the Supabase provider, `RATE_LIMIT_SALT`, and an ingress that supplies a trusted client IP. The database shares each IP's eight-attempt limit across instances for ten minutes. Set `RATE_LIMIT_IP_HEADER=x-vercel-forwarded-for` on Vercel. Other hosts must configure a header overwritten by their ingress. Public reports continue to work independently of the admin sign-in limit.

## Reports and moderation

The **Review** tab lists active warnings with clear votes or flags. Moderators can clear a warning, reopen it, or remove it from the map. Votes update the report's counts. The migration restores unexpired warnings suppressed by the old vote thresholds and preserves explicit admin removals.

Before deploying with Supabase, apply the [admin report views migration](../supabase/migrations/20261227000300_admin_report_views.sql). The signed-in report list shows aggregate views from rollout onward. A public report detail open while online counts once per report in a browser tab session. Local development records the same totals in the JSON store.

Apply the [admin-cleared map pins migration](../supabase/migrations/20261227000400_admin_cleared_map_pins.sql) before deploying the map update. In **Admin → Reports**, **Mark location clear** keeps the pin on the public map as **Cleared** until its existing expiry. The clearing time is recorded for new changes.

## Zone management

Use **Zone suggestions** to review the pins behind a suggestion, or choose **Start zone** under **Reports outside zones** to begin from any report. Adjust the area, choose which active reports to include, and publish the zone. **New zone** publishes an area directly. Dismissing a suggestion keeps its reports on the public map.

For Supabase, apply the [zone publishing migration](../supabase/migrations/20261223000400_publish_zone.sql) after the pin API migration and before deploying the app. It enables **New zone**, **Start zone**, and `POST /api/zones`. Automatic suggestions are available with the local data provider.

Apply the [zone management migration](../supabase/migrations/20261223000500_manage_zones.sql) after the previous migrations and before deploying this version with Supabase. **Manage zones** lets signed-in admins edit details, change the slug explicitly, archive or republish, and see pin counts across all statuses. Archiving keeps report assignments and removes the zone from the public map directory and new-report routing.

Zone deletion defaults to unassigning pins. It can move them to another zone or permanently delete them and their votes. Permanent pin deletion requires typing the zone slug. The database checks the confirmed pin count and applies all row changes in one transaction. The result lists unreferenced `pin-photos` keys, which are eligible for daily cleanup once the objects are over 24 hours old.
