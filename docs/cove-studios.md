# Cove and the optional Pacifica pages

## Navigation

Ask Cove to open Vyra, prepare a Trial Reel, open Marketing Studio, open AI Trading or open AI Arbitrage. Marketing Studio opens inside Vyra. Opening Instagram still opens the website. The three new pages start hidden. Use the existing Cove sidebar settings to show, hide, rename or reorder them. Private tools remain restricted to the owner.

## Instagram and Vyra

1. Configure the existing authenticated workspace, Redis and 64-character hex connected encryption key. Keep existing keys. Set PACIFICA_INSTAGRAM_APP_ID and PACIFICA_INSTAGRAM_APP_SECRET through the existing server secret manager. Register the exact HTTPS origin followed by /api/instagram/callback in the Instagram Login application. Production uses https://pacificacrm.com/api/instagram/callback. Configure the preview origin separately.
2. Confirm app review/access for instagram_business_basic, instagram_business_content_publish and instagram_business_manage_insights. Use a professional Instagram account and confirm native Trial availability. Each user connects individually. The local Vyra vault is never used as the shared account. Reconnect on expiry. Disconnect deletes Pacifica's stored authorization. Review app authorization in Instagram to revoke provider-side access.
3. Follow [private staging](instagram-stage.md). Test a signed PUT from the exact preview origin. Confirm private access and expiration. No permanent public video URL is required. Draft metadata persists separately from the short-lived video.
4. Open Vyra and choose a clip. Preview the vertical crop, trim, and optional opening text. Use edited MP4 commits that selection. Check its audio and timing. The browser encoder uses real time and may drift. H.264/AAC support is browser dependent. An original MP4 is also accepted. The limit is 128 MiB.
5. Prepare a Trial Reel only for authorized media. This uploads the file and creates a manual-graduation trial container. Check processing. Publish requires an explicit click and confirmation for the account, caption and video fingerprint. Only do this for an approved post. No ordinary Reel fallback. Verify uncertain attempts in Instagram before creating a new draft. Cancel before publishing. Refresh Insights on demand. Missing observations are unavailable. No scheduled unattended posting. Native Instagram handles manual graduation.
6. Marketing Studio saves campaign briefs and copy. Draft with Cove invokes the existing hosted provider. Use as Reel caption transfers the text without posting. Existing protected marketing tools are available to the configured owner when the Archon URL is configured. The owner's experiment history remains private.

## TikTok in Vyra

Vyra → TikTok sends a clip to the member's own TikTok drafts and lists their recent public videos with views, likes, comments and shares. The member adds the caption, picks the audience and posts in the TikTok app. Pacifica does not ask for direct posting: TikTok makes posts from unaudited apps private, and its content sharing guidelines refuse tools built only for the developer's own accounts.

1. In TikTok for Developers create an app with Login Kit and Content Posting API. Request user.info.basic, video.upload and video.list. Register https://pacificacrm.com/api/tiktok/callback as a web redirect. A sandbox takes up to 10 accounts you own. Confirm there that drafts arrive before submitting for review.
2. Save PACIFICA_TIKTOK_CLIENT_KEY and PACIFICA_TIKTOK_CLIENT_SECRET as secrets on the Worker. The connected encryption key and Redis are reused. Until both are present the page says setup is needed and hides Connect.
3. The browser sends the MP4 in 10 MB pieces through Pacifica to TikTok's upload host. Nothing is stored, so R2 staging is not needed. TikTok allows 5 unposted drafts per 24 hours.

Access tokens last a day and renew automatically for up to a year. Disconnect deletes Pacifica's copy and asks TikTok to revoke it. Redis namespaces: pacifica:tiktok:v1 and pacifica:tiktok:drafts:v1. Tests: tests/review/tiktok-account.test.mjs.

## Vyra video and social sites

Instagram, TikTok, Facebook, Meta Business Suite and Ads Manager open on the desktop inside Vyra. The native viewer holds one live site. Switching from that site to a tool and back keeps the viewer mounted. A different site replaces it. Switching CRM sections closes the native view, keeps the editor in memory and restores the selected site on return. Sessions are isolated by workspace and member. Browser users receive an explicit external link. Signing in to the site does not grant publishing API access.

Create video turns three scenes into a 12-second local MP4 using canvas, synthesized sound and browser H.264/AAC recording. Use in Reels attaches it for editing, separate approval and TikTok draft handoff. Download MP4 saves the reviewed clip for manual upload in Business Suite. Marketing Studio uses Pacifica's server-side OpenAI configuration only on a draft request. No customer records are attached. Save copy before a full reload or OAuth redirect. Download local files before leaving the session.

Facebook holds ad variations and optional cumulative call totals in the member's encrypted marketing history. Its results are manual snapshots, never automatically summed. Meta handles final Page, audience, budget and publishing choices. No API campaign creation, ad spend, or automatic message sending. The insurance prompts appear only for insurance workspaces. Confirm identity, license, staffing, carrier permissions and phone routing before running a campaign.

Run tests/review/vyra-ui.test.mjs with the CRM loader. Use the same environment as the existing Instagram browser test to run tests/vyra-browser.test.mjs. Set VYRA_REVIEW_PATH only to retain the synthetic review file locally.

## Trading and Arbitrage

Trading supports paper simulations, user-entered prices and fees, and a saved journal. No brokerage or live market-data connection. Arbitrage supports service leads, supplier evidence, cost and margin checks and saved snapshots. No outreach, orders or payments. Cove's optional reviews receive the submitted brief, without tools. Identical prompts in one member and area reuse a sealed result for up to 24 hours. Verify assumptions independently. Keep confidential customer details outside these briefs.

## Verification and rollback

Run the Instagram account test with the access-policy loader. Run the mounted page, Cove composer and paper trade UI tests with the CRM loader. Use node --import tsx --test with tests/review/instagram-reels.test.mjs, instagram-stage.test.mjs, studio-handler.test.mjs, paper-trade.test.mjs and arbitrage-offer.test.mjs. The video export test is tests/instagram-browser.test.mjs. Real provider calls, storage CORS and production authentication require separate checks.

No SQL migration. Encrypted Redis namespaces include pacifica:instagram:v1, pacifica:instagram:reels:v1 and pacifica:studio:v1. Roll back the application release while retaining encrypted receipts, media cleanup policy and connection revocation access.
