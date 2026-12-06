# How to make `labels.txt` (word timings by hand)

**What this is for.** The caption-timing check asks: "does each caption word appear on screen when
the person actually starts saying it?" To answer that, we need the true start of each word,
written down by a human. You make that list once per clip, in the free audio editor Audacity. It
takes about 30–45 minutes per clip.

**How the check uses it.** You label the **original clip** (not a rendered reel). For each test
render, the harness moves your labels to the reel's timeline (dropping any word that was cut) and
compares them with the caption times the renderer reports. It passes when at least 95% of your
words have a caption that starts within 80 ms of your label.

We need labels for three clips:

| Clip                | Language        | What to watch for                                                                                   |
| ------------------- | --------------- | --------------------------------------------------------------------------------------------------- |
| `talking-head-01`   | English         | The easy baseline. Clear speech, quiet room.                                                        |
| `fillers-pauses-01` | English         | Label "um", "uh" and repeated words too, exactly as heard. Pick a stretch with pauses and restarts. |
| `hinglish-hindi-01` | Hindi + English | Type Hindi words in Devanagari (नमस्ते) and English words in English (Wikipedia).                     |

## 1. Get the audio out of the clip

Audacity cannot always open `.webm` or `.ogv` video, so turn the clip into a WAV file first. In a
terminal, from the repository root:

```sh
ffmpeg -i tests/golden/clips/talking-head-01/clip.webm -vn -ac 1 -ar 48000 /tmp/talking-head-01.wav
```

Change the clip id (and `.webm` to `.ogv` for `fillers-pauses-01`). The WAV starts at the same
moment as the video, so its times are the clip's times.

## 2. Open it in Audacity and set it up

1. Install Audacity (free, from audacityteam.org) and open the WAV (File → Open).
2. Turn the track into a spectrogram: click the track name → **Spectrogram**. Speech shows up as
   bright stripes and silence as dark gaps, so word starts are much easier to see than in the
   waveform.
3. Zoom in so 2–3 seconds fill the screen (**Cmd+1** / **Ctrl+1** zooms in, **Cmd+3** / **Ctrl+3**
   zooms out).

## 3. Label words

Pick one stretch of continuous talking, about **40–60 words** (roughly 20–30 seconds). More words
make the check fairer: with 40 words, two slightly-off words still pass; with 20, they would not.

For each word, in order:

1. **Drag across the word** in the track, from the moment the sound starts to the moment it ends.
   Play the selection (**Space**) and nudge the edges until you hear the whole word and nothing of
   its neighbours. The **start** matters most; try to get it within about 20 ms (when zoomed in,
   that is a small sliver of the screen).
2. Press **Cmd+B** (Mac) or **Ctrl+B** (Windows/Linux). A label appears under your selection.
3. **Type the word** exactly as it should appear in a caption, then press **Enter**. Punctuation
   and capitals do not matter ("Store." and "store" count as the same word). One word per label.

Tips:

- Words that run together ("gonna", "wanna"): label them as one word, the way you would caption
  them.
- If you truly cannot hear where one word ends and the next begins, put the boundary in the
  middle of the blend. Don't skip the word.
- A word with a hard start sound (p, t, k, b, d) begins at the small burst, not at the silence
  before it.

## 4. Export

Choose **File → Export Other → Export Labels…** (older Audacity: File → Export → Export Labels…)
and save it as:

```
tests/golden/clips/<clip id>/labels.txt
```

The file has one line per word: start seconds, end seconds and the word, separated by tabs:

```
4.120000	4.395000	Hello
4.410000	4.650000	everyone
```

Don't edit it in a word processor (that can turn tabs into spaces). If you fix something, fix it in
Audacity and export again.

## 5. Check it

Run `pnpm test:golden`. The parser reports the line number of anything it cannot read, such as a
missing word or an end time before the start time.

Like the clips, `labels.txt` files live in the gitignored `clips/` folder and are shared together
with the clips.
