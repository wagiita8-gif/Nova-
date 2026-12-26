# Uploading the integrated NOVA build

This is a complete project archive, not a patch. It already includes the base NOVA project, the basic video composer, and the character-limbs update. Do not upload the three source ZIPs separately.

1. Keep a backup of the currently deployed project ZIP/source.
2. Open the NOVA GitHub repository and switch to the branch you intend to update. Check that this is the branch your Render service is configured to deploy.
3. Upload `NOVA-v0.6-video-composer-integrated.zip` to the repository root and commit it.
4. The existing `.github/workflows/unzip.yml` workflow is configured to unpack root-level ZIP uploads, copy the project files into the repository, preserve the existing GitHub Actions workflows, remove the uploaded ZIP, and commit the extracted source. No manual extraction or separate patch upload is needed.
5. Check the Actions run and the repository files after it completes. The workflow commits to the same branch that received the ZIP.
6. If Render auto-deploys from that branch, wait for its deploy to finish. No environment-variable changes are required for this feature.
7. In the deployed NOVA dashboard, open **Studio > Overview** and run the **FFmpeg self-test**. Use **Studio > Videos** only if the result is `verified`.

## What this update adds

- A Videos tab that assembles 1–8 approved Media Library images into a vertical MP4.
- Optional original background music synthesized by NOVA.
- Preview and download of the finished MP4.
- A limit of three video renders per 24 hours.
- Character limb/pose artwork updates.

This creates image-based videos; it does not generate AI video footage and does not add TikTok, Instagram Reels, YouTube or Facebook video publishing. Those integrations remain separate work.

Do not commit `.env` files, API tokens, or other credentials.
