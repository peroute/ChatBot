"""Narration: one MP3 per scene + character timings, from ElevenLabs.
python3 tts.py [script.json] [out dir] [voice id] [model]   →  <out>/<scene>.mp3 and <scene>.align.json
The key is read from ELEVENLABS_API_KEY, or from the env file named in ELEVENLABS_ENV_FILE (never printed)."""
import base64, json, os, re, sys, urllib.request, urllib.error
VOICES = {"chris": "iP95p4xoKVk53GoZ742B", "jessica": "cgSgspJ2msm6clMCkdW9", "will": "bIHbv24MWmeRgasZH58o", "matilda": "XrExE9yKIg1WjnnlVkGX"}
script = sys.argv[1] if len(sys.argv) > 1 else "script.json"
out = sys.argv[2] if len(sys.argv) > 2 else "build/audio"
voice = VOICES.get((sys.argv[3] if len(sys.argv) > 3 else "chris").lower(), sys.argv[3] if len(sys.argv) > 3 else "")
model = sys.argv[4] if len(sys.argv) > 4 else "eleven_v3"

def key() -> str:
    k = os.environ.get("ELEVENLABS_API_KEY")
    if k: return k
    for line in open(os.environ["ELEVENLABS_ENV_FILE"]):
        m = re.match(r"\s*(?:export\s+)?elevenlabs_api_key\s*=\s*['\"]?([^'\"\s#]+)", line, re.I)
        if m: return m.group(1)
    sys.exit("No ElevenLabs key found")

os.makedirs(out, exist_ok=True)
scenes = json.load(open(script))
for i, s in enumerate(scenes):
    if model == "eleven_v3":      # the most natural model; it reads each scene on its own
        body = {"text": s["text"], "model_id": model, "voice_settings": {"stability": 0.5, "similarity_boost": 0.8}}
    else:
        body = {"text": s["text"], "model_id": model,
                "voice_settings": {"stability": 0.4, "similarity_boost": 0.8, "style": 0.3, "use_speaker_boost": True, "speed": 1.0},
                "previous_text": scenes[i-1]["text"] if i else None, "next_text": scenes[i+1]["text"] if i + 1 < len(scenes) else None}
    req = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_192",
                                 data=json.dumps(body).encode(), headers={"xi-api-key": key(), "Content-Type": "application/json"})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=180))
    except urllib.error.HTTPError as e:
        sys.exit(f"{s['id']}: HTTP {e.code} {e.read()[:400]!r}")
    open(f"{out}/{s['id']}.mp3", "wb").write(base64.b64decode(d["audio_base64"]))
    al = d.get("normalized_alignment") or d["alignment"]
    json.dump(al, open(f"{out}/{s['id']}.align.json", "w"))
    print(s["id"], round(al["character_end_times_seconds"][-1], 2), "s", "| text kept:", "".join(al["characters"]).strip() == s["text"].strip())
