<div align="center">

<img src="app/icons/icon.png" width="112" alt="Moonwalk">

# Moonwalk

**Say what you want done. Moonwalk does it on your computer.**

Made by [DotMoon](https://moonwalk-omega.vercel.app) · [Meet Moonwalk](https://moonwalk-omega.vercel.app/moonwalk.html) · [Latest Windows builds](https://github.com/ThatMaxwell/Moonwalk/actions/workflows/windows.yml)

<img src=".github/images/intro.jpg" width="820" alt="The Moonwalk intro: Moonwalk's own cursor moves a dentist appointment to Friday inside a glass window.">

</div>

> **Early days.** Moonwalk is being built in the open, Windows first. Expect rough edges.

## What it does

- **Lives on the edge of your screen.** A small liquid-glass notch that opens when you need it. Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd>, or tap it. Top, left, right or bottom: you choose.
- **Answers to its name.** Turn on “Hey Moonwalk” in Options. Your computer listens for the name by itself, and nothing you say is sent anywhere until you've called it.
- **Shows when it needs you.** A little “!” appears on the notch when something is your call.
- **Talk or type.** It listens until you pause. No microphone? Just type.
- **Has its own cursor.** A little crescent does the work, and your mouse stays where you left it whenever the app allows.
- **Lets go.** Grab the mouse and it stops.
- **Shows your week as a moon.** It fills up as you use it, and starts new every Monday.
- **Asks first.** Before it sends, buys, deletes or installs, it needs a yes. It never reads or types passwords.

<div align="center"><img src=".github/images/usage.jpg" width="560" alt="The Usage tab: a crescent moon showing 23% used."></div>

## How it's fast

Most computer-use agents take a screenshot, guess where a button is, and click there. Moonwalk asks Windows for the real interface: every button, box and link in the window, by name and position, in a single call. It plans several steps at once, presses the control itself, and only takes a picture when an app doesn't describe itself.

On a plain Windows machine, reading a test window takes about 30 milliseconds and a click about a quarter of a second, before the AI's own thinking time.

The app is written in Rust and draws with the web engine already in Windows, so it ships as one small file.

## What's where

| Folder | What's in it |
|---|---|
| [`app/`](app) | The Windows app. `src/` is the Rust core, `ui/` is the interface |
| [`supabase/`](supabase) | The server: sign-in, weekly usage, and the only place AI and voice keys live |
| [`docs/`](docs) | The DotMoon and Moonwalk websites |

## Build it

You need Windows 10 or 11 and [Rust](https://rustup.rs).

```powershell
cd app
cargo run --release
cargo test --release -- --test-threads=1   # opens a small window and drives it
```

## Set up the server

You need a [Supabase](https://supabase.com) project with Google or GitHub sign-in turned on.

```bash
supabase link --project-ref YOUR_PROJECT
supabase db push
supabase functions deploy moonwalk
supabase secrets set OPENCODE_API_KEY=... FISH_API_KEY=...
```

Then add `http://127.0.0.1:53682/callback` to **Authentication → URL Configuration → Redirect URLs**.

| Secret | What it's for |
|---|---|
| `OPENCODE_API_KEY` | The AI, through [OpenCode](https://opencode.ai) |
| `FISH_API_KEY` | Speaking and listening, through [Fish Audio](https://fish.audio) |
| `MODEL` | Optional. Defaults to `muse-ember-1.1-free` |
| `VOICE_ID`, `VOICE_MODEL` | Optional. Which voice Moonwalk uses |
| `WEEKLY_LIMIT` | Optional. Defaults to `2000` |

Keys belong in Supabase's secrets, never in this repository.

## License

© 2026 DotMoon. All rights reserved. The code is public to read, but it is not open source. See [LICENSE](LICENSE).

Wallpaper in the pictures: a sunset over the Indian Ocean, photographed from the International Space Station. NASA, ISS023-E-057948.
