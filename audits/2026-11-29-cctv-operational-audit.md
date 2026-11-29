# CCTV operational audit — 29 November 2026

Task: an operator must identify the camera, judge whether its received image is usable, inspect a local image-change signal and stop capture reliably.

## Verified defects and repair

- The municipal wall called any cached still LIVE, including indefinitely retained images after failed refresh. Tiles now identify STILL, RETRY or STALE using the original browser receipt clock; online inventory is separately labelled online. No camera-origin observation clock is inferred.
- Final subscription removal did not abort negotiation. The capture pool now owns an AbortController per capture, cancels only after the last subscriber leaves, retains shared users, and excludes cancellation from origin-failure backoff. Browser sweep cancellation also interrupts frame requests and prevents post-cancellation analysis writes.
- Zero-dimension video polling survived decode timeout. WHEP operations now share a bounded deadline and remove owned frame callbacks, timers and listeners on completion/abort. Already-aborted requests never connect.
- Camera selection could briefly display another camera's hook state. Hook snapshots now carry camera identity before rendering. The standalone selector also keys the entire reference/mark/message session by camera; switching cameras stops capture and requires an explicit start.
- Insertion-order refresh could starve cameras at the end of a large wall. Least-recently-attempted scheduling preserves the same concurrency/token limits while touring the full set.
- The 60-second municipal status check was nested inside the 10-minute inventory cache. Independent versioned caches now preserve inventory clocks and reject expired status snapshots; unavailable status becomes unknown.
- Invalid boundary marks/non-finite comparison inputs now produce unknown, rather than a usable comparison.

- Render review found a long close label adding48px to the phone header, and a generic CV control without its geographically anchored signal visible. Compact close wording preserves its accessible name; the camera annotation moves to DeckGL's projected geographic HTML overlay (MapLibre children are forced beneath the map canvas by the installed renderer), displaying camera identity, comparison state and receipt time, with a separate persistent management shortcut. Failed render diagnostics also exposed a frozen fixture clock stalling the installed animation timeline, and focus scrolling the document toward an off-map label. The fixture clock now runs while original image receipt times remain asserted; marker focus preserves scroll, and only geographic annotations are contained by the map viewport. The fixed management shortcut remains available after panning. Current renders must confirm the complete repair.

- Live WL005 player GET returned200 with X-Frame-Options:SAMEORIGIN and no frame-ancestors override. Municipal cross-origin iframes are replaced by content-sized cached-still evidence and direct official SD/HD player links. Water comparison remains opt-in; the preview starts no decoder and never calls cached stills live. A WHEP OPTIONS request returned a gateway-like403 administrative-rules response without origin identification: this does not establish an origin outage or current decoded-frame availability.

## Data and unmet needs

Bounded inspection found operational audit screenshots/provider payloads, scalar feed history and browser-local frame/reference maps. Those locations do not establish a durable camera-frame collection with labels, surveyed elevations, paired gauge observations or validated error bounds. The CV event buffer is process memory, not a footage archive. Preserve existing archives and collection services.

The current watch compares an operator-marked image edge within one open browser tab. It does not identify water reliably under all lighting/PTZ/reflection conditions, run shared continuous monitoring, measure metres, establish safety or issue official warnings. WL005 remains a calibration candidate, not a calibrated instrument. Next evidence needed: authorized retention specification; per-camera datum and reference elevations; paired day/night frames and readings; independent validation across glare, rain, darkness, occlusion and camera movement. Do not train on unlabeled operational screenshots or substitute new receipt clocks for source clocks.

- CI itself had drifted: ubuntu-latest selected26.04, unsupported by the pinned Playwright1.60.0 installer. The browser job now pins Ubuntu24.04; test coverage and deployment gates remain intact. Evidence: run46273797966 browser-install failure.

## Dependency hygiene

The initial pinned production graph reported2low/6moderate advisories, none high/critical. Default Hono wildcard routing is used; the Node entry uses serve, without serveStatic or the adapter WebSocket helper. Updated Hono4.13.23 and Node adapter2.1.11 retain the supported public API/Node>=20 contract, and a scoped FastXML5 override fixes the transitive5.x parser at5.12.0. The candidate lockfile audit reports zero known production advisories at audit time. A real loopback transport test covers the production app health response, denied camera ingestion and authorized malformed-JSON rejection. This is dependency-advisory evidence, not a security certification.

## Verification and release gates

Focused lifecycle, fairness, shared-subscriber, future-clock, boundary and adapter tests accompany the repairs. Independent source review, exact-head full CI, three-width reference/stale/focus renders, main CI, automatic web/API deployment and live version checks are required before a release verdict. Browser fixtures intercept camera requests; they do not prove municipal stream availability or calibrated CV accuracy. Record final run IDs, render evidence and any limits separately in the retained release artifacts.

## Spatial audit scope

Keep the map dominant and related watch actions together. Replace misleading live decoration with a short image-state label; do not enlarge tiles for diagnostics. Existing compact flyover controls are preserved. Review the actual watch/map/wall at 390×844, 1024×900 and 1440×900, including reference, stale/missing data and keyboard focus. A source diff or passing unit suite alone is not a visual pass.

## Bounded live probe

The API reported deployed version 74ab779, a 227-camera municipal directory and live gauge relay on 29 November. Rain/DWR responses were retained snapshots with original clocks. One mayor request reached the 20-second client limit; one bounded recheck returned a critical synthesis (PTTEP3 0.19m above bank). A client timeout does not establish an origin outage. Probe payloads and separate observation/retrieval clocks are retained outside the repository. Missing coverage is not evidence of safety.
