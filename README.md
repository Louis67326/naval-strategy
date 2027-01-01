# Naval Strategy

A modern naval strategy game for iPad Safari, built with TypeScript, Three.js and Vite.

Play: https://louis67326.github.io/naval-strategy/

The full design and milestones are in [docs/PLAN.md](docs/PLAN.md). Milestones 1 to 6 are built.

You start with a coaster and $60,000. Buy goods where they are cheap, sail them to a port that
pays more, and spend the profit on bigger ships. Prices move as you trade. To try the
weapons for free, use Menu, Weapons practice. In its menu, Attack drill sends missiles and a
torpedo at your ship, and Damage drill holes it.

## Controls

| | Touch | Keyboard |
|---|---|---|
| Speed, rudder | Sliders, bottom left | W S, A D |
| Aim | Tap a ship or the sea | Click |
| Fire | Hold Fire | Space |
| Gun sight | Gun sight | F |
| Shell type, aim height | Buttons above Fire | |
| Missile, torpedo | Tap a ship to aim, then Missile or Torpedo | |
| Decoys | Decoys, when a missile or torpedo is close | |
| Find submarines | Sonar button to ping; slow down to listen | |
| Dive | In a submarine: Surface, 15 m, 40 m, 100 m | |
| Aim at a ship you cannot see | Fleet map, tap it, Aim | |
| Reload weapons | Weapons tab in harbour | |
| Fight fire and flooding | Damage button | |
| Repair fully | Repairs tab in harbour | |
| Look, zoom | Drag, pinch | Drag, wheel |
| Change ship | Top right | C |
| Choose a destination | Fleet map, tap a port, Send | |
| Automatic routes | Fleet map, Routes, New route, tap ports in order | |
| Escorts | Fleet map, Ships, tap a warship, Escort | |
| Rob a ship | With a warship: tap the merchant, Order it to stop or Chase it for me, then take money or ship | |
| Pay a fine | Fine tab in harbour, when wanted | |
| Sell a ship | Shipyard tab in harbour | |
| Pause, speed up time | Pause and Time buttons | |
| Trade | Trade button in harbour | |

The game saves itself in the browser. Safari may clear that after a week without playing unless
the game is on your Home Screen; Menu, Save to a file makes a copy.

For full screen on iPad: Share, then Add to Home Screen.

## Development

```
npm install
npm run dev        # local server
npm test           # simulation tests
npm run build      # type check and production build
```

`src/sim` holds the rules and physics and may not use graphics or browser code.
`src/render` draws it, and `src/ui` handles touch and the display.

Every push is tested. Pushes to `main` are also published to GitHub Pages.
