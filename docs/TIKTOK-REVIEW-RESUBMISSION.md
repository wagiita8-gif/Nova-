# TikTok production review resubmission notes

The reviewer identified two concrete corrections.

## App details

- Website URL: `https://nova-1-qipy.onrender.com`
- Web/Desktop URL: `https://nova-1-qipy.onrender.com`
- Use the NOVA dashboard domain in the demo video too. Do not use a URL containing the words `TikTok`, `Tik`, or `Tok`.
- Keep the existing OAuth Redirect URI exactly as registered: `https://nova-atgo.onrender.com/api/platforms/tiktok/callback`.
- Terms of Service and Privacy Policy must point to real, publicly accessible NOVA policy pages; do not enter placeholder URLs.

## Products and scopes

- Keep Login Kit.
- Keep Content Posting API.
- Remove Share Kit because this is a web app and no iOS/Android Share Kit integration is included.
- Remove Webhooks unless a TikTok webhook callback is implemented and demonstrated.
- The invitee web flow requests `user.info.basic` and `video.upload`, and uploads videos as drafts to the TikTok inbox.
- Do not request `video.publish` unless Direct Post is enabled in the developer portal and the demo clearly shows the direct-post flow. The invitee workflow deliberately uses the draft-upload endpoint. **Important:** the existing owner TikTok connector is unchanged and still requests `video.publish` for its Direct Post path. If the reviewer tests that owner connection, configure and demonstrate Direct Post with `video.publish`; otherwise, demonstrate the invitee `video.upload` flow and do not imply the owner Direct Post path is covered by the upload-only scopes.

## Demo video

Show the NOVA web dashboard on the same domain as the Website URL, then:
1. Open the invitee Connections screen.
2. Start TikTok authorization and approve the requested permissions.
3. Return to NOVA and show the account connected.
4. Upload an MP4/MOV video draft, select TikTok, and save it.
5. Review the draft and explicitly authorize sending it to TikTok.
6. Show NOVA uploading the draft and checking its status.
7. Open TikTok and show the inbox notification where the user finishes and publishes the draft.

Do not describe a draft upload as an automatic public post. With `video.upload`, the user completes the post in TikTok.
