# Segovia

A board game for 2 to 4 players, played in the browser against computer rivals.

Rival lords build settlements in one valley. You score a settlement by lighting a beacon on one of its buildings, which then scores nothing. When the last beacon is taken, the game ends.

## Playing

Open `index.html` through any web server, on a laptop or tablet. Choose two, three or four players, your colour and how each rival plays. **How to play** is on the first screen and in the game, with a link to the full [rule book](https://www.wombatgamefactory.com/files/segovia-rulebook.pdf). An unfinished game is kept in your browser and can be carried on later.

Two keys help during a game: **V** switches between the flat board and the angled table view, and **P** hides every panel for a clean picture (P or Escape brings them back).

## Running it

There is no build step and nothing to install for the game itself.

```
npm run dev      then open http://localhost:8080/
npm test         the Node tests
```

The browser checks need [Playwright](https://playwright.dev/), installed once with `npm install` and `npx playwright install`:

```
npm run qa       the sweep of what would be published, then every browser check
```

Or one at a time:

```
node tests/qa/sweep.mjs             nothing private or oversized among the files
node tests/qa/browser.mjs           the site from a sub-folder: whole games, saving, loading, access
node tests/browser/table-game.mjs   the game table in detail
node tests/browser/shell.mjs        first screen, How to play, end screen, saving
node tests/browser/plain-game.mjs   whole games on the plain test screen (index.html?plain=1)
```

The first two of the browser checks take `--browser firefox` or `--browser webkit`. Playwright's WebKit on Windows draws no 3D, so the table view has to be tried in Safari itself.

## Layout

| Folder | What is in it |
|---|---|
| `src/engine/` | The rules |
| `src/game/` | Set-up and the turn, one small choice at a time |
| `src/bots/` | Computer rivals |
| `src/ui/` | The screens |
| `assets/` | Pictures |

## Privacy

The published site uses Google Analytics and Metricool to count visits, subject to the consent banner. Google Analytics also receives anonymous notes of games started, finished and left, and of How to play being opened. No names or typed text are sent. Nothing is sent when the game runs on your own computer. A problem report is a file saved to your computer; it goes nowhere unless you email it.

## Credits

Game design: Dean Morris, Wombat Game Factory. The fonts are Cinzel, EB Garamond and Source Sans 3, used under the SIL Open Font Licence; the licence files are in `src/ui/shared/fonts/`.

## Copyright

© 2026 Dean Morris. All rights reserved. See [LICENSE](LICENSE.md).
