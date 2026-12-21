# Moonwalk

Moonwalk, by DotMoon: say what you want done, and it does it on your computer with a cursor of its own.

## Windows app

`app/` is the Moonwalk app: the moon, a text box, and sign-in through Supabase. It can't use the computer yet.

```bash
cd app
npm install
npm start      # run it
npm test       # test the sign-in
npm run dist   # build dist/Moonwalk.exe
```

## Websites

Two self-contained pages in `docs/`, with no build step:

- `docs/index.html`: DotMoon, the company
- `docs/moonwalk.html`: Moonwalk, the product

## License

© 2026 DotMoon. All rights reserved. This is not open source; see [LICENSE](LICENSE).
