# Story-to-video bridge (v0.7.1 draft)

NOVA now has a bridge from a saved Series episode script into the existing editable Scenes project editor.

## Workflow

1. Open Studio → Series and open a series.
2. Propose an episode and draft its script (or use an episode that already has a saved script).
3. Select **Build editable video project** on that episode.
4. NOVA creates a saved vertical Scenes project with one scene per script scene, dialogue text, a generated background prompt, and staged character layers.
5. In Studio → Scenes, review the project, choose **Make missing visuals + narration**, inspect each scene, then render the MP4.

The bridge does not automatically spend image-generation or TTS quota. Those actions remain explicit in Scenes. The existing image-generation daily cap and FFmpeg verification gate still apply.

## Current limits (important)

- Automatic character staging currently supports fruit characters only. Person and silhouette rigs are rejected clearly rather than silently changed.
- Each scene uses the existing single narration track and selected TTS voice. Dialogue is combined into one spoken narration string with speaker labels; per-character voice assignment is not implemented.
- Character movement is the existing simple start-to-end interpolation. Dialogue-timed acting, lip-sync, independently timed gestures, and facial animation during speech are not implemented.
- Background images are generated separately from the character layers to avoid duplicating characters in the background.
- AI-generated video footage is not produced; NOVA assembles illustrated scenes into an MP4 using its existing renderer.
- Existing scene limits still apply (up to 12 scenes, 15 seconds per scene in the editor, 90 seconds total).

## Files changed

- `core/src/studio/story-project.js`: validates and converts saved episode scripts to scene-project documents.
- `core/src/index.js`: adds `POST /api/studio/episodes/:id/project`.
- `dashboard/src/Studio.jsx`: adds the Series action and opens Scenes after project creation.
- `core/test/studio/story-project.test.js`: conversion and rejection tests.
