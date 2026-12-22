<div align="center">

<img src="app/icons/icon.png" width="112" alt="Moonwalk">

# Moonwalk

**Say what you want done. Moonwalk does it on your computer.**

Made by [DotMoon](https://dotmoon.vercel.app) · [Meet Moonwalk](https://dotmoon.vercel.app/moonwalk) · [Latest Windows builds](https://github.com/ThatMaxwell/Moonwalk/actions/workflows/windows.yml) · [Latest Android builds](https://github.com/ThatMaxwell/Moonwalk/actions/workflows/android.yml)

<img src=".github/images/intro.jpg" width="820" alt="The Moonwalk intro: Moonwalk's own cursor moves a dentist appointment to Friday inside a glass window.">

</div>

> **Early days.** Moonwalk is being built in the open, Windows first. Expect rough edges.

<img src=".github/images/listening.jpg" width="620" alt="Moonwalk listening: a full moon rises from the island and your voice runs along it.">

## What it does

- **Lives on the edge of your screen.** A small liquid-glass notch that opens when you need it. Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd>, or tap it. Top, left, right or bottom: you choose.
- **Answers to its name.** Turn on “Hey Moonwalk” in Options. Your computer listens for the name by itself, and nothing you say is sent anywhere until you've called it.
- **Shows when it needs you.** A little “!” appears on the notch when something is your call.
- **Starts while you're still talking.** Say "open Spotify and play some jazz" and Spotify is opening before you reach the jazz. Until you finish, it only goes places and fills in boxes. Anything that presses a button waits for the end of your sentence.
- **Talk or type.** No microphone? Just type.
- **Gets to know you.** It picks up how you talk, and keeps two small files on your computer that it edits over time: `SOUL.md` for how it is with you, `MEMORY.md` for what it knows about you. They go to the AI when it works on something for you, and nowhere else. Only your own words can change them, never what is on screen. Read them, switch them off or erase them in Options → Memory.
- **Has its own cursor.** A little crescent does the work, and your mouse stays where you left it whenever the app allows.
- **Lets go.** Grab the mouse and it stops.
- **Shows your week as a moon.** It fills up as you use it, and starts new every Monday.
- **Asks first.** Before it sends, buys, deletes or installs, it needs a yes. It never reads or types passwords.

<div align="center"><img src=".github/images/usage.jpg" width="560" alt="The Usage tab: a crescent moon showing 23% used."></div>

## On Android

The same Moonwalk, around your phone's front camera. Tap it, say or type what you want, and it opens apps, taps, scrolls and types for you. Touch the screen and it stops. It asks before the same things, and it never touches passwords.

It needs Android's accessibility permission, which is how it sees and taps the screen. After installing the APK:

1. Open Moonwalk, sign in, and tap **See and tap the screen**.
2. Turn on Moonwalk in the list. If the switch is grey, tap it once, then open Moonwalk's app info, tap the three dots at the top and choose **Allow restricted settings**.

The wake word isn't on Android yet.

## How it's fast

Most computer-use agents take a screenshot, guess where a button is, and click there. Moonwalk asks Windows for the real interface: every button, box and link in the window, by name and position, in a single call. It plans several steps at once, presses the control itself, and only takes a picture when an app doesn't describe itself.

On a plain Windows machine, reading a test window takes about 30 milliseconds and a click about a quarter of a second, before the AI's own thinking time.

The app is written in Rust and draws with the web engine already in Windows, so it ships as one small file.

## What's where

| Folder | What's in it |
|---|---|
| [`app/`](app) | The Windows app. `src/` is the Rust core, `ui/` is the interface |
| [`android/`](android) | The Android app, in Kotlin. It uses the same interface from `app/ui/` |
| [`supabase/`](supabase) | The server: sign-in, weekly usage, and the only place AI and voice keys live |
| [`docs/`](docs) | The DotMoon and Moonwalk websites |

## Build it

You need Windows 10 or 11 and [Rust](https://rustup.rs).

```powershell
cd app
cargo run --release
cargo test --release -- --test-threads=1   # opens a small window and drives it
```

For Android you need Java 21 and the Android SDK:

```bash
cd android
./gradlew assembleRelease
```

It signs with the key in `MOONWALK_KEYSTORE` and `MOONWALK_KEYSTORE_PASSWORD`, or with a debug key when there is none.

## Set up the server

You need a [Supabase](https://supabase.com) project with Google or GitHub sign-in turned on.

```bash
supabase link --project-ref YOUR_PROJECT
supabase db push
supabase functions deploy moonwalk
supabase secrets set GEMINI_API_KEY=... OPENROUTER_API_KEY=... FISH_API_KEY=...
```

Then add `http://127.0.0.1:53682/callback` to **Authentication → URL Configuration → Redirect URLs**.

| Secret | What it's for |
|---|---|
| `GEMINI_API_KEY` | The AI, from [Google AI Studio](https://aistudio.google.com/api-keys). Keys that start with `AQ.` or `AIza` both work |
| `OPENROUTER_API_KEY` | The backup AI, through [OpenRouter](https://openrouter.ai) |
| `FISH_API_KEY` | Speaking and listening, through [Fish Audio](https://fish.audio) |
| `BRAIN_MODELS` | Optional. Which models to try, in order, with commas between them. Defaults to `gemini-helium,gemini-3.6-flash,nvidia/nemotron-3.5-super-vl:free` |
| `VOICE_ID`, `VOICE_MODEL` | Optional. Which voice Moonwalk uses |
| `WEEKLY_LIMIT` | Optional. Defaults to `2000` |

The default models are free because Google and NVIDIA may keep and read what they're sent. They're for testing, not for personal data or for customers, and Google doesn't allow its free tier for users in the EU, UK or Switzerland.

Keys belong in Supabase's secrets, never in this repository.

## License

© 2026 DotMoon. All rights reserved. The code is public to read, but it is not open source. See [LICENSE](LICENSE).

Wallpaper in the pictures: a sunset over the Indian Ocean, photographed from the International Space Station. NASA, ISS023-E-057948.
