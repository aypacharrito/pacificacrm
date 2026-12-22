# Vyra trial batches and Facebook access

## Review workflow

In Vyra, open Trial batches. Change the opening while keeping the detail and invitation fixed. The three lists can produce up to 1,000 distinct scripts. Insurance examples appear for insurance workspaces only. Trim a recording in Create video first if needed. Use 10–60 seconds of owned MP4 footage with sound, or use three animated text scenes. Check portrait framing, the middle title, sound, disclosures and the closing line. Renders run locally while the tab stays visible. Save the plan and individual MP4s before leaving. The JSON plan excludes media and approvals.

Select up to six drafts per group. Check usage rights on each rendered preview before sending to private staging. Preparing sends the clips to Instagram for processing. In Reels, check processing, confirm the correct account and review exact clips and captions before publishing. Use a small sample across different times. The API quota is shared across all API posts for the account and does not guarantee trial eligibility. If a delivery is uncertain, verify in Instagram before proceeding. Failed, cancelled and published rows can be moved to an encrypted, paginated archive. Refresh metrics before archiving. Unconfirmed deliveries stay visible.

## Meta setup for operators

Facebook and Instagram have separate consent flows. Keep the Facebook feature unconfigured until a Facebook Login for Business app and an approved user access token configuration are available. Only request pages_show_list and ads_read. Do not grant Page publishing or ad management. Register the exact HTTPS redirect ending in /api/facebook/callback for the intended Pacifica origin. Keep any previous redirects. Use the separate server settings PACIFICA_FACEBOOK_APP_ID, PACIFICA_FACEBOOK_APP_SECRET and PACIFICA_FACEBOOK_CONFIG_ID with existing encrypted account storage. Never substitute the Instagram app secret.

Saving settings in the Cloudflare dashboard deploys the Worker again from the version that page loaded. If a Git build finishes while the page is open, saving puts the older code back while its script files are already gone. Reload the settings page before saving, then check that /api/health reports the newest commit. If it does not, run the Git build again. Switching back to an earlier version would drop the settings just saved.

From Vyra → Facebook → Facebook connection, select Check Facebook access, then Connect Facebook. Authorize the intended business assets. Return to the same panel and check access again. Empty lists, inaccessible lists, and partial results have different meanings. Seeing an ad account is not proof of billing, Page assignment or ad delivery. Disconnect removes the local grant for the current workspace member, including pending sign-in. Revoke upstream access in Meta when appropriate.

[Meta login configuration](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business/) · [Page tasks](https://developers.facebook.com/docs/graph-api/reference/user/accounts/) · [Ad accounts](https://developers.facebook.com/docs/graph-api/reference/user/adaccounts/) · [Instagram publishing limits](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
