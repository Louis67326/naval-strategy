# Naval Strategy

A modern naval strategy game for iPad Safari, built with TypeScript, Three.js and Vite.

Play: https://louis67326.github.io/naval-strategy/ (once publishing is switched on)

The full design and milestones are in [docs/PLAN.md](docs/PLAN.md). Milestone 1 is built:
a destroyer with a working gun and a freighter, on a simulated sea.

## Controls

| | Touch | Keyboard |
|---|---|---|
| Speed, rudder | Sliders, bottom left | W S, A D |
| Aim | Tap a ship or the sea | Click |
| Fire | Hold Fire | Space |
| Gun sight | Gun sight | F |
| Look, zoom | Drag, pinch | Drag, wheel |
| Change ship | Top right | C |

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
