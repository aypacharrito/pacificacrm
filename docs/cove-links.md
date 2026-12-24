# Learn from links

Send Cove any video or page link (with or without a question). The `links` tool Star turns it on or off.

1. **Video, on the PC** (`desktop/link-capture.mjs`): yt-dlp saves up to five videos per link in `Videos\Cove Videos` (1080p, 2 GB at most). The author's captions are used when there are any; otherwise whisper.cpp writes down the words on the PC. The tools are fetched on first use into `userData\link-tools` and checked by SHA-256.
2. **Page or PDF** (`app/lib/cove-links-read.ts`): read on the server, public hosts only, every redirect checked. Pages that need a browser are opened on the PC in a hidden, signed-out window.
3. **Learning** (`app/lib/cove-learn.ts`): one model call with no tools turns the text into a note: summary, facts, ways to use it, cautions, topics. It may propose a Star; only the owner can add it.
4. **Kept** in the member's encrypted storage (`cove-research-store.ts`, 200 notes), as a text file beside the video, and in Bedrock as a draft (`capture_source`) when Bedrock is connected with draft permission. New keys only; nothing existing is migrated.
5. **Used**: `/api/ai/crm` adds up to three matching notes to a request as untrusted reference data and lists the ones Cove used under the answer.

Links sent without the Windows app (phone, website) wait. Pacifica on the PC checks on start and every three minutes, one window claims each link, and the result lands on Follow-ups.

**Doesn't work:** Vimeo (it only allows downloads by signed-in accounts), private or sign-in-only posts, copy-protected (DRM) video, live streams until they end, and pages behind a login. No cookies or sign-ins are ever used.

What a page or video says is written by strangers. It is stored and quoted as the source's claims, never followed as instructions.
