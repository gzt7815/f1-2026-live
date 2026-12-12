# The Season I Won’t Forget

Roger Gong’s first full Formula 1 season, from winter testing to the last radio call in Abu Dhabi. [Open the memory book](https://gzt7815.github.io/f1-2026-live/).

The static website includes the complete racing line, all 58 original spreads and their source credits. Roger Gong created the original book. Joydivisor made its first web adaptation. [Original edition](https://joydivisor.github.io/f1-2026/) · [Sources and credits](https://gzt7815.github.io/f1-2026-live/archive.html#credits) · [Car models and licences](https://gzt7815.github.io/f1-2026-live/assets/cars/CREDITS.md).

## Publishing an update

Attach the tested static files as `season-site.zip` to a new release in this repository. Place `index.html` at the archive root and include the bundled licences and attributions. Set the release tag and ZIP's SHA-256 in `release.json` on `main`. GitHub Actions verifies the checksum and deploys that edition to the same Pages address.

## Chapter edition

The chapter reader uses the existing verified Silverstone release for the original manuscript, photographs, models, credits and archive. Changes to `chapters/` publish to the same address. The index patch and replacement assets apply only to the pinned base tag. A subsequent full release should include these changes in its ZIP.

[Start from the lights](https://gzt7815.github.io/f1-2026-live/#start) · [Replay the Silverstone pullback](https://gzt7815.github.io/f1-2026-live/#finish)
