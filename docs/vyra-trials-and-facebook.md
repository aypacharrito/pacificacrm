# Vyra trials and Facebook access

## Making trials

Vyra opens on one page. Type what the video is about, or ask Cove (“make a video about renewals”). Cove writes three openings with the same middle and ending, so the results show which opening works. The previews are drawn by the same code as the finished MP4. Edit words changes the text and the agency line. Use my own video puts the words over a 10–60 second MP4 with sound.

Send to Instagram renders the chosen videos on this device in real time, uploads them to private staging and asks Instagram to process them. Vyra checks processing by itself for a few minutes. Posting is a separate confirmation that lists every caption, checks the account and quota, and stops at the first problem. If a delivery is uncertain, check Instagram before trying again. Details holds the archive, cancel, view counts and the editor for a longer clip.

Vyra has no tabs. Get calls, TikTok, Facebook and Google Ads open from the page. Marketing Studio opens when you ask Cove for it.

## Meta setup for operators

Facebook and Instagram have separate consent flows. Keep the Facebook feature unconfigured until a Facebook Login for Business app and an approved user access token configuration are available. Only request pages_show_list and ads_read. Do not grant Page publishing or ad management. Register the exact HTTPS redirect ending in /api/facebook/callback for the intended Pacifica origin. Keep any previous redirects. Use the separate server settings PACIFICA_FACEBOOK_APP_ID, PACIFICA_FACEBOOK_APP_SECRET and PACIFICA_FACEBOOK_CONFIG_ID with existing encrypted account storage. Never substitute the Instagram app secret.

Saving settings in the Cloudflare dashboard deploys the Worker again from the version that page loaded. If a Git build finishes while the page is open, saving puts the older code back while its script files are already gone. Reload the settings page before saving, then check that /api/health reports the newest commit. If it does not, run the Git build again. Switching back to an earlier version would drop the settings just saved.

From Vyra → Accounts → Facebook → Facebook connection, select Check Facebook access, then Connect Facebook. Authorize the intended business assets. Return to the same panel and check access again. Empty lists, inaccessible lists, and partial results have different meanings. Seeing an ad account is not proof of billing, Page assignment or ad delivery. Disconnect removes the local grant for the current workspace member, including pending sign-in. Revoke upstream access in Meta when appropriate.

[Meta login configuration](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business/) · [Page tasks](https://developers.facebook.com/docs/graph-api/reference/user/accounts/) · [Ad accounts](https://developers.facebook.com/docs/graph-api/reference/user/adaccounts/) · [Instagram publishing limits](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
