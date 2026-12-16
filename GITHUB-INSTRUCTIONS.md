# GitHub placement instructions

Repository: `wagiita8-gif/Nova-`  
Recommended branch: `feature/nova-self-promotion-images`

1. Download and extract this ZIP.
2. Open the repository on GitHub and switch to `feature/nova-self-promotion-images`.
3. Upload the included `campaign` folder into the repository root, preserving the folder structure.
4. If GitHub reports that `campaign/nova-self-promotion-launch.md` already exists, replace that file with the included version only if you want this revised campaign copy. Do not create a second copy with a different name.
5. Commit the files to the feature branch, not `main`.
6. Do not change Render environment variables or resume publishing as part of this file upload.

The SVG is a reusable source graphic. Some publishing flows require PNG or JPEG rather than SVG; if the Facebook publishing adapter rejects SVG, export the SVG to PNG before uploading it to a post. The existing automatic Gemini image-generation code is separate and remains disabled.

This package does not implement automatic asset selection or upload from the dashboard. It supplies the content and reusable graphic; wiring a static asset into NOVA's queue/publisher is a separate code task.
