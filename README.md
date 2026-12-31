<div align="center">

<img src="app/icons/icon.png" width="112" alt="Moonwalk">

# Moonwalk

**Say what you want done. Moonwalk does it on your computer.**

Made by [DotMoon](https://dotmoon.vercel.app) · [Meet Moonwalk](https://dotmoon.vercel.app/moonwalk) · [Download for Windows](https://github.com/dotmoonAI/Moonwalk/releases/latest/download/Moonwalk.exe) · [Download for Android](https://github.com/dotmoonAI/Moonwalk/releases/latest/download/Moonwalk.apk)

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
- **Tidies your files.** With [Manilla](https://dotmoon.vercel.app/manilla) on your PC, say "clean up my downloads" and it does. It asks before it moves anything, and you can undo it all.
- **Asks first.** Before it sends, buys, deletes or installs, it needs a yes. It never reads or types passwords.

<div align="center"><img src=".github/images/usage.jpg" width="560" alt="The Usage tab: a crescent moon showing 23% used."></div>

## On Windows

Moonwalk is new, so Windows doesn't know it yet and might stop you the first time. If it says "Windows protected your PC":

1. Click **More info**.
2. Click **Run anyway**.

Only do this with a Moonwalk you downloaded from here or from [the website](https://dotmoon.vercel.app/moonwalk).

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
| [`supabase/`](supabase) | The server |
| [`docs/`](docs) | The DotMoon and Moonwalk websites |

## License

Copyright (C) 2026 DotMoon. Licensed under the [GNU AGPL-3.0](LICENSE) (AGPL-3.0-only). You can use it, change it and share it. Keep the credit to DotMoon, and keep your copy open under the same license, also when people use it over a network. It comes with no warranty.

The names "DotMoon" and "Moonwalk" and their logos are not part of the license: give your version its own name.

Not ours, and under their own licenses:

- Hanken Grotesk font: SIL Open Font License 1.1.
- Inter font: SIL Open Font License 1.1.
- Speech models in `app/ear`: Apache 2.0 and MIT. See [`app/ear/README.md`](app/ear/README.md).
- three.js in `docs/day/moon`: MIT.
- Spoken lines, sounds and music made with ElevenLabs: ElevenLabs' terms apply.
- The marks of other companies, which belong to them.

[Privacy](https://dotmoon.vercel.app/privacy) · [Terms](https://dotmoon.vercel.app/terms)

Wallpaper in the pictures: a sunset over the Indian Ocean, photographed from the International Space Station. NASA, ISS023-E-057948.
