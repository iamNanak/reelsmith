# Which clips to add

The golden suite needs **30 real clips by Dec 18** (3 per category). Each category exists because
it breaks a different part of the engine. A clip is useful only if it is _hard in the way its
category says_.

## Every clip

- A real person talking (or moving, for mask-only categories), filmed on a phone if possible.
- **Vertical 9:16** preferred (horizontal is OK, it tests cropping). Phone's normal camera app.
- **10–60 seconds.** Longer is fine; cut the best 30–60 s.
- **Speech audio on** (except where marked "silent OK").
- Legal to use: your own recording (with the people's consent), or a licence that allows reuse:
  CC0, public domain, CC-BY, CC-BY-SA, Pexels or Pixabay licence. **Not** YouTube, Instagram,
  TikTok or "non-commercial" (CC-NC) videos.
- No private information on screen (addresses, phone numbers, faces of people who didn't agree).

## The 10 categories

| #   | id prefix         | What to film / find                                                         | What it tests                    | Audio     |
| --- | ----------------- | --------------------------------------------------------------------------- | -------------------------------- | --------- |
| 1   | `talking-head`    | You, facing the camera, quiet room, normal light. The baseline.             | everything                       | speech    |
| 2   | `podcast`         | Two people seated, talking to each other, sometimes over each other.        | two speakers, captions, masks    | speech    |
| 3   | `walk-and-talk`   | Talking while walking outdoors, phone held or on a gimbal; some wind.       | moving mask, wind noise          | speech    |
| 4   | `low-light`       | Evening room with one lamp, face dim and grainy.                            | mask on noisy frames             | silent OK |
| 5   | `backlit`         | Sitting in front of a bright window or sun; face darker than background.    | halo around hair, mask edges     | silent OK |
| 6   | `hair-hands-face` | Long or loose hair moving, hands gesturing in front of the face, a cap.     | the hardest mask case            | silent OK |
| 7   | `hinglish-hindi`  | Natural Hinglish or Hindi speech, e.g. "Aaj main aapko batata hoon…".       | word timing, Devanagari captions | speech    |
| 8   | `noisy-room`      | Talking in a café, near a fan or TV, or on a street.                        | speech detection, transcription  | speech    |
| 9   | `fillers-pauses`  | Unscripted: answer a question off the cuff with "um", "uh" and long pauses. | filler and silence cuts          | speech    |
| 10  | `hfr-hdr`         | iPhone with HDR on (default) and one at 60 fps.                             | colour (HDR→SDR) and frame rate  | silent OK |

Tips for the hard ones: for **fillers-pauses**, don't rehearse; ask yourself a question and answer
it. For **hair-hands-face**, explain something with your hands near your face. For **hfr-hdr**,
record on an iPhone with default settings (it records HDR) and once with 4K 60 fps.

## How to add a clip

1. Make a folder `tests/golden/clips/<id>/`, e.g. `tests/golden/clips/fillers-pauses-02/`, and put
   the video in it as `clip.mov` (or `.mp4`). The folder is gitignored, so videos never go into git.
2. Add an entry to `tests/golden/manifest.json`:

   ```json
   {
     "id": "fillers-pauses-02",
     "file": "fillers-pauses-02/clip.mov",
     "category": "fillers-pauses",
     "language": "en",
     "source": "own recording",
     "author": "Nanak",
     "license": "own",
     "notes": "Unscripted answer, 4 'um', two 2-second pauses"
   }
   ```

   Every field is required (the manifest schema is strict). Read `durationMs`, `width`,
   `height`, `fps` and `hasAudio` from `ffprobe -show_streams -show_format <file>`.

3. Run `pnpm test:golden`. It checks the file exists and the id is unique.

## Word-timing labels (optional, high value)

For the caption-timing check (words within 80 ms), hand-label 40–60 words of a clip in Audacity
and export them as `tests/golden/clips/<id>/labels.txt`. Step-by-step guide:
[`LABELS.md`](LABELS.md). Three labelled clips are enough to start: `talking-head-01`,
`fillers-pauses-01` and `hinglish-hindi-01`.
