# Notepad Pro 2.0 — update film (Dark Tech Keynote)

1920×1080, 24 fps, 63.6 s. Sequel to the v1.5 launch film and built in the same grammar: dark stage with grid, one blue accent (`#4D9DFF`), caret-born transitions, light sweeps, keycaps, a whip, an additive score in D major pentatonic and the same foley families. English voice-over (Kokoro `am_michael`, as in the first film), English captions as UI toasts and `subtitles_en.srt`. Call to action: notepadpro.zafarsyah.my.id.

**Revision note.** The first cut drew the app by hand in Indonesian and broke with the v1 film. This cut puts the real Notepad Pro 2.0 frontend on screen: the repo (tag `v2.0.0`) runs in a browser with mocked Tauri IPC and demo notes, and every interaction (typing, selection, AI panel, streamed answer and diff, Replace, Ctrl+K, Markdown preview with a real Mermaid render, Zen, pin) is captured frame by frame (`cap2/`, `capture/`).

## Facts (commits `v1.6.0..v2.0.0`)

| Feature | Commits | On screen |
|---|---|---|
| AI assistant for selected text (Ctrl+J, bubble menu "AI") | `bc08aed`, `db666ff`, `a2f4bca` | Real panel: actions, quota line, Fix spelling & grammar with the word diff, Replace |
| Secret text sent as `[HIDDEN]` | `bc08aed` | Real notice "Secret text is sent as [HIDDEN]. Tick to include it" |
| Command palette, Ctrl+K | `ea9480f`, `a0f6e6f` | Notes & recent, typing "sync", Enter |
| Mermaid in Markdown preview (Ctrl+Shift+M) | `ea9480f` | Real diagram rendered by mermaid |
| Zen mode (F11) | `ea9480f` | App's own Zen view with "Exit Zen" |
| Always on top | `ea9480f` | Pin button, "Window pinned on top." toast |

## 1. Three structures

1. **Changelog countdown.** Six ticked items. A list with a frame around it.
2. **Side by side v1 vs v2.** Two windows halve every feature; unreadable.
3. **From the v1 ending, one draft to calm.** Open on the v1 film's final image (name + blue caret); the caret types "2.0" and the window opens out of it, as in v1. One messy draft (typos, Dutch tilt, shaker) is selected (the turn) and cleaned by the AI; then each feature removes friction: jump (Ctrl+K), see (Mermaid), focus (Zen: the frame empties, the score drops to one voice), keep it beside you (always on top). End like v1: wide product shot, name, CTA.

**Chosen: 3**, because it continues the first film literally and has a turn.

## 2. Beat sheet (100 bpm, beat 0.6 s)

| t | Picture | VO |
|---|---|---|
| 0.0 | caret types "Notepad Pro", light sweep | l01 "Notepad Pro just got its biggest update." |
| 3.6 | "2.0" pill, scrambled digits roll in | l02 "Version two." |
| 5.4 | name collapses into the caret; 6.0 window expands from it | |
| 6.0 | real typing, spelling squiggles bloom, tilt grows | l03 "First drafts are always messy." |
| 12.0 | selection word by word, bubble menu with AI, Ctrl+J | l04 "Select the text, and press Control J." |
| 14.3 | AI panel; hover Improve / Summarize / Translate | l05 "The new AI assistant improves, summarizes or translates it, right inside your note." |
| 20.4 | Fix spelling & grammar, stream, diff, Replace + sweep | |
| 24.0 | push into the secret notice | l06 "Secret text stays hidden. No account, no API key." |
| 28.8 | whip; Ctrl+K, "sync", Enter | l07 "Control K jumps to any note." |
| 34.2 | Ctrl+Shift+M, Mermaid renders, nodes light per beat | l08 "Mermaid code turns into a diagram." |
| 40.2 | F11; window grows into the Zen screen, quiet typing | l09 "Press F eleven, and everything else disappears." |
| 46.8 | pull back: small window pinned over a browser | l10 "Need a reference? Pin it on top of every window." |
| 52.4 | near-silence | |
| 52.8 | wide product, Notepad Pro 2.0, tagline | l11 (on screen) |
| 58.8 | Download free + URL | l12 "Download it from the link on screen." |

## 3. Sound

Same palette as v1: marimba, vibraphone, bowed vibraphone, glockenspiel (VCSL, CC0), sine pulse, synthesized foley (keys, keycaps, glass landings, whooshes, grains, felt). Mess = detuned and scattered; product = centred, in key. Additive ladder 14.4–40.2, Zen drops to one sustained voice, ladder + pad for always on top, near-silence 52.4–52.8, D major 9 on the CTA. Voice ~10 dB over the music, ducked.
