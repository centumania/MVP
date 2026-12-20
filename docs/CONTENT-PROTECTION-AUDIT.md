# CentuMania — content protection audit

Written 20 Dec 2026. Dev only; nothing here is live. The site is a website, not a native app.

**No website can stop a screenshot, a screen recording, or a second phone pointed at the screen.** Nothing below claims to. The aim is to make copying slower, to make a leaked copy traceable to one account, and to stop one account being shared.

## What each measure really does

| Measure | State | Effect | How it is beaten |
|---|---|---|---|
| Moving watermark: name, student ID, last 4 digits of the mobile | Built, tested on dev | **Traces** a leaked recording to an account. Stays on in full screen. Moves every 7 seconds. Playback pauses if the watermark is removed or hidden. | Blurring or cropping the recording; editing the page code with developer tools |
| One playing session per account | Built, tested on dev | **Prevents** two devices playing at once. The newest session wins; the older one stops and earns no credit. | Sharing the password and watching at different times |
| Short-lived signed video links (6 hours) | Built and unit-tested; **not tested against Bunny**, because no account exists yet | **Prevents** a copied link working later or being posted publicly. The signing key and storage password stay on the server. | Downloading the file while the link is valid |
| No permanent public video address | **Not done.** Today the videos are files on this computer, served openly by the local site. | — | — |
| Hidden-tab time never counts; the video now pauses when the page is hidden | Built (counting was already server-side) | **Prevents** credit for a class left playing unseen | Leaving the page visible and walking away |
| No skipping ahead; speed capped at 1.5×; 100% watch needed | Already built, unchanged | **Prevents** completion without playing the class. Checked on the server from real playback time. | Playing it without paying attention |
| Seeks, pauses, speed and tab switches recorded per session | Already built | **Detects** unusual playback after the fact. Nobody reviews it yet: there is no report or alert. | — |
| Right-click, download button, picture-in-picture, casting, drag, text selection off on the video | Built | **Discourages** casual saving | Developer tools, browser extensions |
| Blocking keyboard shortcuts and developer tools | Not built, on purpose | Would only discourage; easily bypassed, and it breaks normal use | — |
| Screenshot / screen-recording detection | Not possible on a website | — | — |
| DRM (Widevine, FairPlay, PlayReady) | Not built | Would **prevent** ordinary screen recording on most phones and stop file downloads | A second camera |

## What is still open

1. **The Bunny account.** The signed links are written for a Bunny CDN pull zone with URL token authentication (SHA-256 form). Bunny documents an older and a newer token format, so the first upload must be tested against the real zone before anything goes live. Needs in `.env.local`: `BUNNY_CDN_HOST`, `BUNNY_TOKEN_KEY`, optionally `BUNNY_VIDEO_PREFIX`. The upload script is not written yet.
2. **A link is not tied to one student or device.** Anyone holding a link can use it until it expires. Bunny can also lock a link to an IP address; that breaks playback when a phone moves between Wi-Fi and mobile data, so it is left off.
3. **Account sharing over time is not detected.** Only simultaneous playback is stopped. Counting distinct devices per account needs a new table.
4. **DRM needs a different delivery.** Plain MP4 files cannot carry DRM. It needs Bunny Stream (or a similar service) with its DRM option and a streaming player, and the "no skipping, watch 100%" checks would have to be rebuilt on that player. Cost and plan not checked.
5. **Blocking screenshots needs native apps, and there will be none for this batch** (owner's decision, 20 Dec 2026: website only). Android can block capture inside an app; iOS can only detect it. A website can do neither, so screenshots and screen recording stay possible; the watermark is the answer to them.
6. **The watermark shows part of the mobile number on screen.** A student sharing their screen in a study group shows it too. Only the last four digits are shown.

## Not changed

The 100% completion rule, first-attempt scoring, and the lesson flow work as before. The class was played on dev after these changes: the video ran, the watermark showed three lines and moved, and a second session on the same account stopped the first within about 20 seconds.
