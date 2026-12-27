# NOVA Compose video upload and publishing update

This update adds bounded MP4/MOV support to the existing Compose workflow. It does not replace the animation engine or add TikTok/YouTube support.

## What changed

- Compose accepts MP4 and MOV videos up to 50 MB, previews them locally, and uploads raw file bytes rather than base64 JSON.
- Video uploads are staged in Neon for up to 24 hours, then attached to per-platform queue items in a dedicated `nova_video_assets` table. The per-file limit is 50 MB and total stored/staged video is capped at 250 MB. No external storage service or new environment variable is required.
- The same uploaded video can be copied to the Facebook and Instagram variants while each platform keeps its own caption, approval and schedule.
- Facebook Page videos use the Page Videos endpoint and the configured Page access token.
- Instagram videos use the Reels container flow (`media_type=REELS`, public signed HTTPS video URL, processing-status polling, then `media_publish`).
- The public video URL is protected by the same short-lived HMAC signing scheme as image delivery.

## Supported inputs and limits

- `video/mp4` and `video/quicktime` only.
- 50 MB maximum per video. This is intentionally conservative for the current Render/Neon deployment.
- The file must be an MP4/MOV container with an `ftyp` signature. This does not prove codec compatibility; Meta may still reject unsupported codecs or dimensions. H.264 video with AAC audio in an MP4 container is the preferred test format.
- Instagram must be a connected professional account linked to the configured Facebook Page, and `NOVA_PUBLIC_URL` must be a public HTTPS URL.

## First live test

1. Deploy the ZIP.
2. Open Compose and select Facebook and/or Instagram.
3. Attach a short MP4, preview it, add a caption, and choose **Save it for review** first.
4. Confirm the queue item says Video attached.
5. Approve and schedule one Facebook test, then check the platform result in NOVA's log.
6. Repeat with Instagram, which publishes as a Reel and waits for Meta's processing status.

Do not test both platforms with an auto-approved post until the review-only upload and account permissions have been checked. Live Meta API calls and the real Neon schema were not available in this offline code test.

## Explicit limitations

- No chunked/resumable upload from the dashboard; files over 50 MB are rejected.
- No video trimming, cover-frame selection, subtitle editing or automatic codec conversion in Compose.
- Meta API acceptance depends on current account permissions, file codecs, account eligibility and platform-side processing.
- This update does not make NOVA generate fully animated cartoons. It lets Compose accept and publish existing video files.
