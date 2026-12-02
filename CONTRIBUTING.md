# Developing drag

Install Node.js 22.12 or later and run `npm ci`. Start the editor with `npm run dev`. To preview a production build, run `npm run build` and `./start.command`.

Run `npm run check`, `npm run test:unit` and `npm run test:browser` to check editor changes. Use `DRAG_BROWSER` to select Chromium, Firefox or WebKit. Run `python3 -m unittest discover -s tests -p 'test_*.py'` for packaging checks.

Build the macOS app with `npm run package:desktop`. Building the portable Windows app requires NSIS and `npm run package:windows`. Test the packaged apps with disposable profiles before release. Keep third-party notices with both distributions.

Use UTC for author and committer dates. In a new checkout, enable the repository hook with `git config --local core.hooksPath .githooks` and run commit and merge commands with `TZ=UTC`, for example `TZ=UTC git commit`. When replaying commits, check the original author date as well.
