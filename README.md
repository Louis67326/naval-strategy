# Naval Strategy

A modern naval strategy game for iPad Safari, built with TypeScript, Three.js and Vite.

Play: https://louis67326.github.io/naval-strategy/

The full design and milestones are in [docs/PLAN.md](docs/PLAN.md). Milestones 1 to 17
are built; 18 to 22 are planned: two nations across the ocean, diplomacy and land, airplanes, military aviation, and a
tech tree.

You start with a coaster and $60,000. Buy goods where they are cheap, sail them to a port that
pays more, and spend the profit on bigger ships, factories, harbours and islands. Prices move as you trade. To try the
weapons for free, use Menu, Weapons practice. In the menu there, Attack drill sends missiles and a
torpedo at your ship, and Damage drill holes it.

## Controls

| | Touch | Keyboard |
|---|---|---|
| Speed, rudder | Sliders, bottom left | W S, A D |
| Look, zoom | Drag, pinch | Drag, wheel |
| Trade | In harbour, the top card: Buy, Set sail, and at the other end Sell everything | |
| Buy or sell an exact amount | In harbour, tap the goods | |
| Choose another destination | Map, tap a harbour, Send | |
| Pause, speed up time | Pause and clock, bottom | |
| Change ship | Tap the ship's name, top left | C |
| Buy a new ship | Map, Buy a new ship. Works at any time, also at sea | |
| Compare two ships | In the shipyard or under Buy a new ship: Compare on one, then on the other | |
| Carry passengers | With a ferry, cruise ship or liner: choose where to go, they come aboard by themselves and pay on arrival | |
| Fish, survey, fight fires, mend, dredge, carry a ship | Map, tap the ship, choose its job | |
| Name, colour, pattern, upgrades, sell a ship | Your ship, in harbour; upgrades and selling need a shipyard | |
| Automatic routes | Map, Routes, New route, tap harbours in order | |
| What happened | Messages, bottom; tap one to go there | |
| Aim | Tap a ship or the sea | Click |
| Fire | Hold Fire | Space |
| Gun sight | Gun sight | F |
| Missile, torpedo | Tap a ship to aim, then Missile or Torpedo | |
| Fast and cruise missiles, heavy torpedoes, depth charges | The same: aim, then tap the button | |
| Drones | Aim at a ship to strike it; aim at the sea, or at nothing, to send one to look | |
| Lay mines | On a minelayer, at least 1.8 km from a harbour: Lay mine | |
| Clear mines | With a minehunter, go slowly within 650 m of a mine on the map | |
| Smoke, jammer | Their buttons, on ships that have them | |
| Board from afar | On a submarine hunter: aim at a ship that has surrendered, Board by air | |
| Decoys | Decoys, when a missile or torpedo is close | |
| Find submarines | Sonar button to ping; slow down to listen | |
| Dive | In a submarine: Surface, 15 m, 40 m, 100 m | |
| Aim at a ship you cannot see | Map, tap it, Aim | |
| Helicopters, jets | On a carrier: aim, then Helicopters or Jets to search there, Air torpedo or Jet strike to attack | |
| Fight fire and flooding | Damage button, when there is damage; otherwise Menu | |
| Repair, reload weapons, pay a fine | In harbour: Repairs, Weapons, Fine | |
| Escorts, towing, salvage, supply | Map, tap the ship, choose its task | |
| Rob a ship | With a warship: tap the merchant, Order it to stop or Chase it for me, then take money or ship | |
| Buy, build or sell factories, harbours and islands | Map, Property, tap a harbour or island | |
| Shares, takeovers, relations, agreements, gifts | Map, Companies, tap a company | |
| Votes and contracts | Map, Council or Contracts | |

Weapons appear only when there is something to aim at.

The game saves itself in the browser. Safari may clear that after a week without playing unless
the game is on your Home Screen; Menu, Save to a file makes a copy.

Under Graphics in the menu, Quality chooses Auto, Low, Medium or High. Auto gives up effects when frames run late.
Text size and a frame rate display are there too.
Menu, Graphics test shows the same scenes for about a minute and lists the frame rate and the cost of each
effect.

When "Update" appears in the bar at the bottom, tap it to load the newest version. Menu shows the date of the
version you have.

For full screen on iPad: Share, then Add to Home Screen. After one visit with a connection it also
works offline.

## Development

```
npm install
npm run dev        # local server
npm test           # simulation tests
npm run build      # type check and production build
```

`src/sim` holds the rules and physics and may not use graphics or browser code.
`src/render` draws it, `src/ui` handles touch and the display, `src/audio` makes the sounds and
`src/offline` stores the game for playing offline.

Every push is tested. Pushes to `main` are also published to GitHub Pages.
