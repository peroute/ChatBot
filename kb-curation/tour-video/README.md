# Tour video (How it works)

The narrated tour (about two and a half minutes) that plays on **How it works**. The finished files are in
`web/public/how-it-works/` (`tour.mp4`, `tour.vtt` captions, `tour-poster.jpg`). This folder only rebuilds them, for
example after the screens change.

| File | What it does |
|---|---|
| `script.json` | The narration, one entry per scene. |
| `tts.py` | Reads each scene with ElevenLabs (voice Chris, model `eleven_v3`, the most natural-sounding one) and saves the audio plus timings. Needs `ELEVENLABS_API_KEY`, or `ELEVENLABS_ENV_FILE` pointing at an env file that holds it. Other voice: `python3 tts.py script.json build/audio jessica`. |
| `timeline.py` | Turns the timings into scene lengths, cue points (when a highlight or click happens) and the captions file. |
| `capture.mjs` | Signs in to a local copy of the app and screenshots each screen at 2× (and records where the buttons are). |
| `src/index.jsx` | The Remotion video: app window, camera moves, highlights, cursor clicks, intro and outro. |

## Rebuild

Record against a **local copy** of the app, never the live server: the capture clicks Publish, Release, Approve and
Publish version.

1. Run the app locally on a copy of the server database (`pg_dump` on the server, load it locally), API on 8010 and
   `next build && next start -p 3010` (a production build, so the dev badge isn't in the pictures).
2. In that copy, stage the example AI suggestion the article scene shows: a pending AI update on a published K-12
   article that a live chatbot entry follows (article 781, Proctor Information: the two Proctorio guide lines its web
   page has and the article lacks), so the change carries through To do, Release, Chatbot review and Publish. Set a
   `CHATBOT_FEED_TOKEN` and `KB_DOC_URL_K12` locally so the switch and the document line show as they do on the
   server. Save a signed-in session to `build/state.json`. Take a database snapshot first: every capture run uses the
   example up, so reload the snapshot before running it again.
3. Then:

```bash
cd tour-video && npm install && npx playwright install chromium
mkdir -p build public
node capture.mjs                                      # screenshots → public/, positions → src/boxes.json
ELEVENLABS_API_KEY=… python3 tts.py && cp build/audio/*.mp3 public/
python3 timeline.py                                   # src/timeline.json + build/tour.vtt
npx remotion still src/index.jsx Tour build/check.png --frame=1900   # spot-check a frame
npm run render
ffmpeg -i build/tour-raw.mp4 -c:v libx264 -preset slow -crf 25 -pix_fmt yuv420p -tune stillimage \
  -af loudnorm=I=-16:TP=-1.5:LRA=11 -c:a aac -b:a 128k -movflags +faststart ../web/public/how-it-works/tour.mp4
cp build/tour.vtt ../web/public/how-it-works/tour.vtt
ffmpeg -ss 26 -i ../web/public/how-it-works/tour.mp4 -frames:v 1 -vf scale=1280:-2 -q:v 3 ../web/public/how-it-works/tour-poster.jpg
```

Changing only the words: edit `script.json`, run `tts.py` and `timeline.py`, render. Cue phrases in `timeline.py` must
still appear in the narration.
