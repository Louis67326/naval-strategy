# Naval Strategy: game plan

A modern naval strategy game for iPad Safari. You start with a cargo ship, buy goods at
one port, sell them for more at another, and use the profit to build a bigger merchant
fleet. Warships let you rob other companies' ships, if you can live with the consequences.

**Status:** milestones 1 to 12 are built. Milestones 13 to 17 are planned: sections 12 to 16 describe
them. Passages marked "Later" are ideas, and all numbers can still be tuned by playing.

## 1. Principles

- **One currency: money.** No premium currency, research points, crew points or materials.
- **Two ways to earn.** Trade is steady and safe. Raiding other people's ships pays more
  at once, but costs shells, damage, fines and trouble with the navy.
- **Nobody starts on you.** There are no pirates or raiders. Nobody attacks a player who
  has done nothing wrong; any fight is one the player picked.
- **Harbours are always open to you.** No dispute, vote, crime, weather or queue ever shuts you out
  of one, and each can always fill your ship. Only a ship too long for the quay cannot dock.
- **Real physics, readable controls.** Ships have weight and momentum, but every action
  works with one thumb or one tap.
- **60 fps on iPad.** Visual quality gives way before the frame rate does.

## 2. Architecture

```
src/sim/      Rules and physics. Plain TypeScript: no Three.js, no browser APIs.
src/render/   Three.js. Reads simulation state, never changes it.
src/ui/       Touch input and HUD. Sends commands to the simulation.
src/audio/    Sounds, all made in code. Listens to the simulation's events.
src/offline/  Service worker that stores the game for playing without a connection.
src/main.ts   Fixed-step loop that connects them.
tests/        Vitest. Runs the simulation with no browser.
```

- `World.step()` always advances exactly 1/60 s. Rendering interpolates between steps, so
  a slow frame never changes the physics.
- Changes enter through commands (`setHelm`, `setAim`, `setTrigger`, later `buyGoods`,
  `setCourse`). One-off happenings leave as events (`fired`, `splash`, `hit`).
- Randomness comes from a seeded generator. Same seed and commands, same result, which
  makes tests, saves and bug reports repeatable.
- The boundary is enforced: `tsconfig.sim.json` compiles `src/sim` without browser types,
  and a test rejects imports that leave the folder.
- Units are SI. +Y is up, +X east, -Z north. In ship space +X is the bow, +Z starboard.

### Performance budget (16.6 ms per frame)

| Part | Budget | How |
|---|---|---|
| Simulation | 2 ms | Full physics near the camera; distant ships use a cheap route model |
| Render, CPU | 4 ms | Under 250 draw calls, reflections and shadows included; merged and instanced geometry |
| Render, GPU | 9 ms | One ocean mesh, one shadow map, automatic quality (section 9) |

## 3. Ocean and ship physics

**Waves.** A sum of 12 Gerstner waves whose sizes come from the Pierson-Moskowitz
spectrum for a given wind speed, travelling at the real deep-water speed. The simulation
and the ocean shader use the same 12 waves, so a ship sits on the water you see. Small
ripples and foam are visual only.

**Buoyancy.** Each hull is divided into columns. Each column pushes up with the weight of
the water it displaces. Heave, pitch, roll, trim and stability all follow from that; none
is animated.

**Movement.** Thrust against quadratic drag gives top speed and stopping distance. The
rudder uses the Nomoto steering model: weak at low speed, slow to start and stop a turn.
Water pushes the hull sideways in a turn, which slows it and heels it outward. A ship always turns
along a curve: with no way on it keeps its heading, whatever rudder, tugs or thrusters do. Tugs only
make the curve tighter. Hulls never pass through each other, at sea, in harbour or over a wreck
that is still near the surface.

**Weather.** Fine, cloudy, rain, fog and storm follow each other at random, each lasting a while.
It is the same everywhere on the map. It changes the waves gradually, and fog and rain shorten
the range at which lookouts and periscopes see; radar sees through fog. It can be set to always
fine in the menu.

**Later:** weather that changes by region, currents, shallow water and grounding, harbour
tugs, and a cargo load that changes draft and handling.

## 4. Combat

### Guns
The player picks a target; fire control works out lead, drop and own-ship motion. The
turret has a real turning speed, firing arc and reload. Shells are simulated in flight with
air drag. Later: several turrets, shell types (high explosive, armour piercing,
anti-aircraft) and close-in guns that shoot at missiles.

### Missiles
Built. Range 1.2 to 9 km. A missile flies 10 m above the sea at 290 m/s, is kept up to date by
the ship that fired it, and switches to its own seeker 4 km out. One hit cripples a ship with
fire, wreckage and a hole at the waterline, but seldom sinks it. Each costs $80,000. The
defender has layers, and the outcome depends on how many missiles come at once:

| Defence | Works |
|---|---|
| Interceptors (frigate, destroyer) | By themselves, out to 6.5 km. Each has a 45% chance, one launch every 3.5 s |
| Close-in gun (frigate, destroyer) | By itself, in the last 1.5 km, one missile at a time |
| Foil | Dropped with the Decoys button. Each cloud gets one chance to fool each missile, best for small ships |

In trials a frigate stopped nearly all of 2 missiles, but 8 at once got one or two through.

### Torpedoes
Built. Range 0.35 to 5 km at 45 knots for four minutes. Steered by wire while the firing ship can
still detect the target, then they home on noise within 1 km. They explode under the keel and
flood two or three compartments: one usually sinks a coaster, two a frigate. Counters:

- **Noise decoys**, which a torpedo circles until they run down.
- **Running away** at speed, if it was fired from more than about 2.5 km.
- **Being quiet:** it homes on the loudest ship, so slow ships are harder to find.

They are also the only weapon that reaches a submarine under water. They do not tell friend from
bystander among ships the firing side may attack.

### Radar
- Warships see an average ship at about 9 km and cargo ships at 5 km. Large ships show up
  further off, small ones less far. Rough seas shorten the range. Land blocks the view.
  These ranges are far shorter than real ones because the map is small.
- All your ships share one picture. Other people's ships appear on the map where they were
  last seen, and fade away after four minutes out of sight.
- A contact is "unknown" until one of your ships has been within 4 km.
- Escorts and the navy are bound by the same rule: they chase only what they can detect.
- A warship's radar is heard by other warships at 13.5 km, with a rough position only. The map
  draws a circle round such a contact. Weapons need a better position than that.

Radar jamming was planned and left out: foil, interceptors and the close-in gun are enough layers.

### Sonar
- Warships always listen. How far depends on the noise of the other ship, its depth and your own
  speed: above about 20 knots you hear nothing. What is heard has a position error that shrinks as
  bearings taken over time cross.
- Pinging finds quiet submarines within about 3.5 km with a good position, but any ship with
  sonar hears the ping 9 km away.
- A boundary between warm and cold water at 60 m hides what is on the other side of it.

### Submarines
Built. $3 million, 10 torpedoes, no gun. Under water, radar, shells and missiles cannot touch it.

| Depth | Good for |
|---|---|
| Surface | Full use of radar, boarding, docking |
| 15 m | Periscope: sees 4.5 km, hard to find |
| 40 m | Deepest it can fire from |
| 100 m | Below the boundary, hardest to hear, but blind |

It is found by going fast, by pinging and by a ship that pings. Serious flooding forces it up.

### Damage and flooding
- Each ship has 6 to 12 watertight compartments and systems inside them (engine, rudder,
  radar, each weapon).
- A hit makes a hole of some size at some height. Water enters according to hole area and
  depth and is added as weight in that compartment, so list, trim and sinking come from
  the same buoyancy code.
- Pumps, counter-flooding and repair teams fight it. Fires damage systems and spread.
- Ships are lost by running out of buoyancy or capsizing, not by a health bar.
- Built in milestone 3: every ship survives any one compartment opened to the sea. Explosive
  shells make large holes and fires; armour-piercing shells go through both sides and can strike
  below the waterline. Crews restore systems to 70% at sea; structural damage needs a port and
  money. Running aground or colliding at speed also holes the hull. A lost ship takes its cargo
  with it, and a player left with no ships is given a coaster.

## 5. Economy and trade

> Modelled on Shipping Lanes as described for this project: buy cargo at one port, carry it
> in your ship, sell it for more elsewhere. That game's wiki could not be opened while
> writing this, so its exact goods, prices and ships are not copied. All names and numbers
> below are original.

### The core loop
1. Dock at a port and open the market.
2. **Buy** goods with your own money, up to your ship's capacity.
3. Sail them yourself, or assign a route.
4. **Sell** at a port where the price is higher, and keep the difference.
5. Buy a bigger or faster ship and repeat.

You own the cargo you carry. If the ship sinks, the cargo and the money in it are gone.

### Ports
Eight ports on eight islands at the start, on a map about 20 km across. The first idea of 60 km made every
trip over an hour; now a coaster's trip is about 20 minutes, or under 2 at 15x time. Each
port has goods it produces (cheap), goods it consumes (dear) and a berth size limit; three
have shipyards. Docking means being inside the ring of buoys below 3 knots; a pilot with tugs then brings the ship
alongside a pier, while trade is already open.

**Harbour pilots** (`src/sim/pilot.ts`) keep crowded harbours free of accidents. Ships on autopilot are
given a berth while still on their way, and each stops at a place of its own off the piers. From there
the pilot works out a way of arcs and straight lines, ahead and astern, that ends stern first at the
berth. A ship sets off only if nobody else's way crosses its own, and one going out leaves with its bow
towards its next waypoint. When all seven berths are taken, ships lie at anchor in the roads and trade
from there. Passing ships keep off the water in front of the piers.

Later: loading time in proportion to cargo, and repairs.

### Goods
| Good | Base price per tonne | Character |
|---|---|---|
| Grain | 40 | Bulk, steady, good first cargo |
| Coal | 55 | Bulk, heavy |
| Crude oil | 90 | Needs a tanker |
| Steel | 140 | Heavy |
| Liquid gas | 260 | Needs a gas carrier |
| Vehicles | 420 | Needs a large hull |
| Fresh food | 480 | Needs a refrigerated ship, and 1% of it spoils every minute at sea |
| Machinery | 600 | Strong demand swings |
| Electronics | 1,500 | Little weight, high risk |

### Prices
Each port has stock and a normal stock level for each good.

```
price = base * clamp((normal stock / stock) ^ 0.5, 0.4, 2.5)
```

- Buying lowers stock and raises the price as you buy; selling does the reverse. Large
  orders cost more per tonne, so one route cannot be milked for ever.
- Production and consumption pull stock back to normal over time.
- **A harbour never runs out.** It can always completely fill any ship
  that fits its quay, with any goods that ship can carry, however many ships loaded just before. Only
  your money limits what you buy. To make that work:
  - Goods a harbour makes are stocked for several of the largest ships at once, so filling one raises
    the price by 30% at most.
  - Other goods may run low. Then the harbour brings in more from outside at its highest price, 2.5
    times normal. You can always fill up, but it pays to buy where goods are made.
  - Selling works the same way: a harbour takes the whole load, at a falling price.
  - Valuable goods are bulky, so they fill the hold with fewer tonnes. Otherwise a giant ship full of
    electronics would earn $100 million in one trip. A ship for 40,000 t of grain is completely full with
    about 13,000 t of vehicles, 8,000 t of machinery or 4,000 t of electronics.
- A 4% gap between buy and sell price stops profit from trading within one port.
- Prices seen from afar show their age. Visiting a port refreshes them.
- Later: events (strike, shortage, war) that move prices for a while.

### Shipbuilding
Ships are bought at shipyards with money and delivered after a build time.

| Ship | Cargo | Speed | Price |
|---|---|---|---|
| Coaster (starter) | 3,000 t | 13 kn | given |
| Freighter | 12,000 t | 16 kn | 400,000 |
| Tanker | 25,000 t oil | 15 kn | 900,000 |
| Container ship | 40,000 t | 22 kn | 2,500,000 |
| Patrol ship | none | 26 kn | 300,000 |
| Frigate | none | 29 kn | 1,800,000 |
| Destroyer | none | 32 kn | 4,000,000 |
| Submarine | none | 20 kn | 3,000,000 |

These were the first eight; section 10 lists the sixteen that came later. All can be bought now. Running costs are fuel, repairs and ammunition, all paid in money. Fuel never puts
you in debt. A player who docks with almost no money, no cargo and no order gets a $20,000
advance, so the game cannot be lost for good.

### Property
Everything on the map can be owned. It is bought, built and sold under Property on the fleet
map. Property earns money by itself, and selling it returns 60%.

| Property | Buy or build | What it does |
|---|---|---|
| Farm, mine, steelworks, car works, machine works, electronics factory | $0.3 to 1.5 million | Income, and more of its goods in that port |
| Fishery | $0.6 million | Income, and more fresh food in that port |
| Gas terminal | $1.3 million | Income, and more liquid gas in that port |
| Oil field | $1.2 million | Income, and **fuel is free** for your whole fleet |
| Munitions factory | $1.5 million | Income, and **shells, missiles, torpedoes and decoys are free** |
| Shipyard | $2.5 million | Ships there cost 20% less and repairs are free |
| Harbour | $1.2 to 3 million | Income from its trade, and dues from every visiting ship |
| Island | $0.5 to 4 million, or $1.5 million to raise a new one | Rent. Building on it costs a quarter less. Only its owner may add harbours |

- One oil field or one munitions factory anywhere is enough. Without one, the normal price is paid.
- Factories take 5 minutes to build, harbours and new islands 10. New harbours and islands are
  placed by tapping the map, and the game says why a spot will not do.
- Up to 16 harbours and 12 islands. Most property pays for itself in about five hours, slower than
  ships do, so it is for players who already have a fleet.

## 6. Cargo routes

Built in milestone 2: pick a port on the chart and the ship finds its own way round the land,
steers there and docks.

Built in milestone 4, on the fleet map:

- A route is a list of stops, each with orders: buy up to N tonnes below price X, sell
  above price Y, wait until full.
- Ships on routes sail, dock and trade by themselves using the same market as the player.
- Paths avoid land and follow sea lanes; the player can draw a safer, longer detour.
- Escorts can be assigned to a ship or route and hold formation.
- A route list shows profit per hour, and flags routes that lose money or lose ships.
- "Whatever pays best" is the normal order: it buys a little at a time of the goods that earn most
  at the next stop, allowing for cargo other ships are already taking there. Limits are set as a
  share of the normal price, so they suit any goods.
- Ships on routes repair themselves in port, leave harbour one at a time and give way to each
  other. Two ships both on autopilot never damage each other.
- **Lookouts** (`src/sim/lookout.ts`). Once a second every ship that steers itself works out where all ships near it
  will be over the next three and a half minutes, from the course they mean to take. If its own way passes too
  close, it compares other courses and speeds and takes the cheapest that keeps clear of ships and land. Harbour
  pilots look at every ship on their way too, and let a ship go only where it has open water ahead.
- Steering a ship by hand interrupts its route or escort; one button sends it back.
- Time can be paused or run at 5x, 15x or 30x. Ships nobody is watching are worked out ten times a
  second with simple physics.

## 7. Other people's ships, piracy and the navy

There are **no hostile pirates or raiders**. The player is the only pirate.

### Names
Every ship has a name of its own: yours, other companies' and the navy's. Nobody uses one that is taken.
The name on both sides of the hull is always the one shown above the ship, and it changes at once when
you rename it.

### Traffic
Merchant ships of four companies, eight at first, carry real cargo between the same ports. Large ones
often have an escort. They use the same ships, autopilot and physics as the player's fleet.

### Robbing a ship
1. **Find** a merchant on the map or by eye. Its card shows its cargo once it is identified.
2. **Catch it** with a warship. Steer yourself, or order a chase from the map or the card.
3. **Make it surrender.** Order it to stop from within 3 km. Nervous captains obey; others
   need shells close by or hits. Captains with a warship near them are much braver.
4. **Come alongside** and choose:
   - *Take the money:* 30% of the cargo's value plus 1% of the ship's price, and it sails on.
   - *Take the ship:* it joins your fleet with its cargo. Sail it to a port, sell the cargo
     for pure profit, then keep the ship or sell it at a shipyard for up to 25% of its price.

Sinking a merchant earns nothing: the cargo goes down with it.

### Consequences
- Every threat, hit, robbery and sinking raises a **wanted level** from 0 to 5. One ship attacked never
  adds more than one level, whatever is done to it, and a plain robbery adds less than half of one.
- **Only the escorts of the very ship you attacked** open fire on the ship that did it. Every other
  warship near by stays out of it, even those of the same company.
- **From level 1 the navy sends ships**, more and larger at higher levels as far as it has them, to where you were
  last seen. They hunt only your warships that broke the law, never your traders, and do
  not fire into harbours. From level 3 they use missiles and torpedoes, and from level 4 a
  submarine comes too. Their weapons pass your other ships by. They ping for your submarines.
- **The navy has a budget.** It owns real ships: at the start 2 patrol ships, 2 frigates, a
  destroyer and a submarine. Its only income is a 10% duty on the cargo that merchants land, and
  your fines. From that it pays for new ships, which take time to build, and for repairs, fuel,
  shells, missiles and torpedoes. What you sink is gone until it can pay for another, and a navy
  ship out of ammunition goes home. Robbing merchants also cuts its income. Ships on the fleet map shows
  what it has left.
- Shells, missiles and torpedoes of other people's ships can only ever hit your ships that broke
  the law. Stray ones do no harm to the rest.
- The level falls by one every 10 minutes out of trouble, or at once by **paying a fine** in
  any port ($100,000 at level 1, rising to about $1.1 million at level 5).
- Your other warships and escorts shoot back by themselves when the navy is near.

### AI layers
1. **Traffic and navy (twice a second):** which voyages to make, when to surrender, how many
   navy ships to send.
2. **Ship's captain (every tick):** passages round land, keeping station, closing to gun
   range and circling so that all guns bear, going home when badly damaged.

## 8. Controls

| Action | Touch |
|---|---|
| Look around | Drag on the sea |
| Zoom | Pinch |
| Choose target or aim point | Tap ship or sea |
| Speed / rudder | Sliders under the left thumb |
| Fire | Hold button under the right thumb |
| Trade | In harbour: the top card buys, sets sail and sells. Tap goods for an exact amount |
| Fleet map | Map button; tap a ship or harbour. Routes are made by tapping harbours in order |
| Property | Map, Property; tap a harbour or island |
| Messages | Messages button, or tap a message that stays on the screen |
| Change ship | Tap the ship's name |
| Settings, damage teams, graphics test | Menu |

Buttons are at least 44 pt and clear of the iPad's rounded corners and home bar. The
strategic map can be paused or sped up.

**Guide.** A new player gets one short instruction at a time, with the button to press
highlighted, until the first cargo is sold. It can be skipped, and restarted from the menu.

**Sound.** Engine, sea, rain, guns, explosions, warnings and money. Safari allows sound only after
the first tap. It can be switched off in the menu. Made anew in milestone 17, see section 16.

**Offline.** After one visit with a connection, the game starts and runs without one.

**Updates.** The game looks for a newer version when it is opened and every 10 minutes. "Update" then
appears in the bar at the bottom; tapping it saves and loads the new version. The menu shows the date of the version.

## 9. Graphics overhaul (built, milestones 8 and 9)

The look changes; the rules do not. Nothing in `src/sim` may change for this, and the same 12
waves still carry the ships.

### What a frame consists of (built)
1. Foam map, which now also holds oil slicks.
2. Clouds, at a third of the resolution with up to 24 samples per line of sight, then smoothed.
3. Mirror picture at half resolution: everything above the water seen from below the surface,
   with the simple ship models.
4. Shadow map, fitted to the length of the ship being watched.
5. The scene, with its full range of brightness and four samples per pixel edge.
6. Light shafts at quarter resolution, in the shadow of clouds and ship, plus the glow of up to 8 lamps.
7. Glow, colours, and conversion for the screen.

One file, `glsl.ts`, holds the light, haze, clouds and lamps for every material, so that a change of
weather or hour reaches them all. A day lasts 4 hours of game time, 2 h 43 min of it with the sun up;
the menu can hold it at midday. Darkness and the time of day do not affect radar, sight or trade.

### Ships up close (built)
- **Two models for each class**, made in code when the game starts (0.3 s for all eight) and shared by all
  ships of the class. The detailed one has 8,000 to 72,000 triangles and is used up to 900 m away on High,
  550 m on Medium and 260 m on Low. The gun sight counts as being nearer. The hull follows the same outline
  that the simulation floats.
- **One material with many kinds of surface:** painted plates with weld seams, rust and streaks, decks that
  get wet and dry again, bare metal, containers, glass, rope and rubber. All the parts of a hull cost one draw call.
- **Damage:** every open hole shows torn plates at the place where the simulation has it. Soot stays after
  the crew has patched it, until a port has repaired the ship.
- **Particles:** up to 9,000 at once. The processor describes each one only when it starts; the graphics chip
  works out its path from drag, gravity and wind. Ships leak oil when holed and when they sink.
- **Camera:** comes as near as about 20 m from the side of a ship. The ship you look from is hidden in the gun sight.

### What changes
| Part | Before | After |
|---|---|---|
| Terrain (built) | One plain mesh per island with coloured corners | Detailed near the camera and simple far away. Rock, grass, sand and wet shoreline with real surface detail, cliffs, surf on beaches, thicker forests |
| Water (built) | Reflects the sky only | **Planar reflections** of ships, islands and harbour lights, broken up by the waves. Clearer shallows |
| Light (built) | Sun, one shadow map, flat haze | Sharper shadows near the ship, **volumetric light**: sun shafts through cloud and fog, glowing smoke and lamps. Time of day, with lit harbours and ships at night |
| Clouds (built) | Painted on the sky | Layered clouds that match the weather and cast shadows on the sea |
| Particles (built) | A few hundred simple puffs | Thousands, moved by the graphics chip: funnel smoke that drifts with the wind, bow spray, shell splashes, fire, sparks, debris, oil slicks |
| Ships (built) | Simple shapes in plain colours | **High-poly models** with rails, cranes, containers, antennas and lifeboats, and simpler versions for distance |
| Materials (built) | Plain colour | **PBR materials**: painted steel, rust, wet decks, glass and wood that react properly to light. Damage leaves scorch marks and torn plates |
| Camera (built) | Direct picture | Soft glow on bright lights and sun, gentle colour grading |

### Keeping 60 fps
- **Settings:** Automatic, Low, Medium and High in the menu. Automatic is the default. When frames
  run late it gives things up in this order: volumetric light, reflection sharpness, number of
  trees and amount of smoke and spray, shadow sharpness, and only then resolution. With Low, Medium or High
  only the resolution adapts.
- **Budget on High,** out of 16.6 ms per frame on the graphics chip:

| Part | Budget |
|---|---|
| Sea, land, ships and sky | 6 ms |
| Reflections, at half resolution and with simple models | 2 ms |
| Shadows | 1.5 ms |
| Volumetric light, at quarter resolution | 1.5 ms |
| Particles | 1 ms |
| Glow and colour | 1 ms |

  That leaves about 3 ms spare. The draw call limit goes up from 100 to 250, reflections and
  shadows included. The simulation keeps its 2 ms.
- **Graphics test:** a menu entry that plays the same one-minute scene every time and shows the
  frame rate of each part, then what each effect costs in milliseconds. It was built first, because speed on a real iPad cannot be measured
  anywhere else, and each effect is judged by it before the next one is added.
- **Heat:** an iPad slows down when warm, so the test that counts is the one after 20 minutes of play.

### Decisions
- Stay on WebGL 2, which the game uses now and every recent iPad supports. WebGPU would mean rewriting
  the sea shaders and would leave older iPads out.
- Reflections assume a flat sea and are then bent by the waves. They are right near the ship and only
  approximate in big seas, where they are faint anyway.
- Models and surfaces are made in code, or taken from free (CC0) sources listed in the repository.
  The whole download stays under 20 MB, so that offline play keeps working.

## 10. More ships (built in milestone 10)

From 8 kinds of ship to 24. Each new one has a job at which nothing else is better, so no ship makes
another pointless. A test compares every pair.

### Cargo ships
| Ship | Cargo | Speed | Price | What it is for |
|---|---|---|---|---|
| Feeder | 6,000 t | 18 kn | 300,000 | Fast, and the largest that fits every port |
| Bulk carrier | 30,000 t | 14 kn | 700,000 | Cheapest way to move grain and coal, and takes nothing else |
| Refrigerated ship | 8,000 t | 21 kn | 800,000 | The only ship for fresh food |
| Car carrier | 15,000 t | 20 kn | 1,400,000 | Vehicles only: twice as many as others its size, loaded very quickly |
| Gas carrier | 20,000 t gas | 19 kn | 2,000,000 | The only ship for liquid gas |
| Supertanker | 90,000 t oil | 14 kn | 4,000,000 | Large ports only |
| Giant container ship | 120,000 t | 23 kn | 8,000,000 | Large ports only, slow to turn |

### Support ships
| Ship | Speed | Price | What it is for |
|---|---|---|---|
| Tug | 14 kn | 200,000 | Tows damaged ships home and pulls grounded ones free |
| Salvage ship | 15 kn | 900,000 | Recovers part of the cargo from wrecks |
| Supply ship | 22 kn | 2,000,000 | Refuels, rearms and repairs warships at sea |

### Warships
| Ship | Speed | Price | What it is for |
|---|---|---|---|
| Missile boat | 38 kn | 900,000 | Four missiles, very fast, sinks easily |
| Corvette | 30 kn | 1,000,000 | Cheap escort against submarines |
| Cruiser | 32 kn | 8,000,000 | Best defence against missiles, protects ships near it |
| Helicopter carrier | 28 kn | 12,000,000 | Helicopters find ships and submarines far away and drop torpedoes |
| Small submarine | 16 kn | 1,500,000 | Very quiet, few torpedoes |
| Battleship | 28 kn | 15,000,000 | Heaviest guns and armour, but helpless against submarines |

### What comes with them
- **Two new goods.** One per cent of fresh food spoils every minute at sea. Gas needs its own ship and
  pays well. Each has a producer that can be built: a fishery and a gas terminal.
- **Support ships work by themselves.** Pick one on the fleet map and choose whom to help. A tug also
  fights fire and flooding, then tows the ship to the nearest harbour that can take it. A salvage ship goes to a wreck
  shown on the map, brings up part of the cargo and keeps it to sell. Old wrecks are found from time to
  time, and every loaded ship that sinks leaves one. A supply ship stays with a warship.
- **Helicopters** fly up to 15 km from their carrier. They search where you aim, or round the ship, and
  carry its torpedoes. A carrier on escort duty keeps one in the air by itself.
- **The cruiser** shoots at missiles aimed at any friendly ship near it.
- **The battleship** has armour, which lowers the damage of every hit.
- **Your own colours:** hull colour and name for each ship.
- **Upgrades** at a shipyard, for money: engine, hold (magazines on a warship), hull, radar. Two per
  ship. They raise the selling price of the ship too.
- Companies and the navy use the new ships as well. The navy still has to pay for its own.
- The shipyard gets a picture and a comparison for each ship, sorted into cargo, support and war.
- Jets and mines came with milestone 15; passenger ships follow in milestone 16.

Built after the graphics overhaul, so that every new ship is modelled only once.

## 11. Companies, shares and politics (built in milestones 11 and 12)

### Real companies (built in milestone 11)
The four companies are real businesses, with the same rules as the navy: nothing comes from nowhere.

- **Trade:** each has its own money and begins with two ships and some property. It buys cargo on the
  same markets as you and sells it where the price is good, so its ships move prices too. It pays for
  fuel, crews, repairs, munitions, harbour dues and the navy's duty. What you rob is its loss.
- **Growth:** every ten minutes its board decides: order a ship (built at a yard, and paid for first),
  trade the smallest ship for a larger one, hire an escort, buy or build a factory, buy a harbour, or
  buy shares in another company.
- **Characters:** *Northern Line* is careful, *Calder Shipping* builds factories, *Sable & Sons* takes
  risks, and *Blue Anchor* fights on price.
- **Property:** you can buy a company's factory or harbour for a quarter more than the usual price.
  Its harbours stay open to you. Ships of 100 m and more pay dues there, $100 a metre, and so do other
  companies' ships in yours. Nobody is turned away for want of money.
- **Bankruptcy:** a company that owes more than everything it has would bring is closed. You have 15
  minutes to buy its ships (half price), factories and harbours (70%) before other companies may. A new
  company with $3,000,000 is founded after 15 minutes, so the sea never empties.

### Shares (built in milestone 11)
Everything is paid in money, still the only currency.

- Each company has 1,000 shares. A share is worth its part of what the company owns plus two hours of
  average profit, so sinking or robbing its ships really does push the price down.
- Buying raises the price and selling lowers it, as with goods, and there is a gap of 6% between the two.
  Buying and selling straight back always loses money. The push wears off in about 20 minutes, so
  patient buyers pay less. Buying a whole company at once costs about a third more than it is worth.
- **Dividends:** every hour a company pays part of its profit to its owners: 30%, or 80% if it is told to.

| You own | You get |
|---|---|
| Any share | Dividends, and a look at its accounts |
| 10% | 10% off dues, ships and repairs in its harbours |
| 25% | A vote on what it spends its profit on; it never begins a dispute with you |
| Over 50% | Control: you set its routes, order and sell ships, and build, all with its money; no dues. You also decide its politics |
| 100% | Merge it into your own business: ships (up to the limit of 16), property, money and debts |

- Companies also buy shares in each other, up to 20%.
- The Companies tab on the fleet map shows the price over the last six hours, owners, ships, property,
  profit, accounts and relations.

### Politics (built in milestone 12)
- **Relations** between each pair of companies, and between each company and you, run from -100
  (hostile) to 100 (close). They follow from deeds: undercutting prices, buying large parts of a
  company, robbing, rescuing a ship, gifts, votes, paying dues, keeping or breaking contracts. Each
  change is listed with its reason, and old grudges fade slowly. Friends of a company you rob mind too.
- **Agreements** last three hours and cost money. Better relations make them cheaper.

| Agreement | Needs relations of | Effect |
|---|---|---|
| Lower dues | 0 | Half the harbour dues, both ways |
| Price deal | 20 | 4% more for what each sells where the other has property |
| Quiet deal | 30 | Attacks on its ships make you only half as wanted |
| Alliance | 60 | All three, no disputes, and it votes with you |

- **Disputes** last two hours and begin when relations fall below -35 between companies, or -40 with
  you: double dues, a price war (6% less for goods where the other has property), a boycott (factories
  earn a quarter less) and, only between companies, closed harbours. Settle yours with money or an
  agreement. In the companies' disputes you can take a side: that side wins, and the loser pays it.
- **The council** meets once every game hour, and its business is known half an hour before. Votes go by
  what everyone is worth. It decides on the duty (5, 10 or 15%), the size of the navy, fines, harbour
  dues, and 5% extra for sellers of one good, which the navy's money pays for. You can propose a motion
  yourself and pay companies for their votes.
- **Contracts:** up to three offers at a time, sized to your ships. A delivery pays about a quarter more
  than the market, and only goods from another harbour count. An escort pays when a warship of yours has
  stayed near the ship for most of a voyage. Breaking one costs goodwill.
- **Rescues:** now and then a company's ship loses its engine. Its crew mends it in 40 minutes, but the
  company pays a fee if your tug brings it in first.
- **News** lists what has happened and how it moved the price of shares.
- **Control:** with a quarter of its shares a company never begins a dispute with you. With more than
  half you decide on its agreements and disputes, and it votes as you do.
- It is all on the fleet map: under Companies, Council, Contracts, and Messages for the news.

**The rule that nobody attacks an innocent player stays.** Disputes are fought with money, harbours and
votes. No company ever sends warships against you or blocks your ships by force, however bad relations
are. Only crimes bring out escorts and the navy.

**Every harbour stays open to you at all times,** whoever owns it and however bad relations are.
Companies and the council cannot close one to you, refuse to load or unload you, or hold back goods.
The most they can do is raise your dues, to twice the normal amount at most. Companies can close
harbours to each other.

## 12. Graphics, second round (built in milestone 13)

### Funnel smoke
Smoke used to hang in the air in long lines, worst when time was sped up: a puff lasted 8 to 15 seconds of real
time while the ship moved in game time.

- Puffs age, drift and fade in game time, like the ship that made them. So do fire, spray, oil, bubbles and the
  trails of missiles.
- They are laid along the path the ship took since the last frame, so a fast ship leaves no dotted line.
- A trail is at most one and a half ship lengths long, at any ship speed and any time speed, and fades out.
- `tests/smoke.test.ts` measures the trail at 1x, 5x, 15x and 30x.

### Buying new ships from anywhere
- **Buy a new ship** stands under Ships on the fleet map. No ship has to be docked anywhere; all can be at sea.
- First the ship, with picture, price and job, then the yard that builds it. The nearest yard that is big enough
  comes first. The new ship waits there.
- Ships being built are listed with the time left, and a message says when one is ready and where.
- A ship that cannot be bought says why: too little money, fleet full, or no yard large enough.
- Yards are marked on the map, the Shipyard in harbour stays, and the guide points to the button once a
  second ship is affordable.

### Ships
- Names on bow and stern, company names or hull numbers on the sides, draught marks and load line. They are
  painted on a small picture for each ship, made when it first comes close.
- Flags in the colour of the hull, people at work on deck, hatches that open over missiles, rudders and screws.
- Plates buckle round holes and fire glows inside them. Masts lean over gutted sections, and large ships break in
  two where they were hit worst as they go down. The graphics chip bends the model, so it costs little.

### Islands
- Each island has a character: mountainous with snow (Calder), farmed (Reach), sandy with palms (Midway), wooded
  (Sable), rocky (Skerry) and heath (Tarn). Islands that are built take turns. `landUse.ts` decides what every
  place is used for, and ground, trees and farms all follow it.
- Fields with hedges, farms, roads from harbour to harbour, streams that run down to the sea, firs, broad-leaved
  trees, palms and bushes. Trees are planted around the viewer, a few squares in each frame.
- Ground tiles change shape gradually into the coarser tile behind them, so they no longer jump.
- The coast, all ground below 4 m and the surroundings of harbours stay exactly as the simulation has them.

### Buildings and harbours
- Ships lie alongside piers, bow to the sea, held by ropes. Cranes drive to the ship in front of them, lower
  their booms and move containers. Breakwaters keep the sea out; running into one puts a ship aground.
- Towns have streets, houses, terraces with shops, offices, a church and a town hall. Each town has its own
  style of walls and roofs.
- What a harbour trades can be seen on the quay: silos, coal, tanks, steel, cars and so on, with a railway and
  lorries. Every factory can be told by its shape. Harbours you own fly your colours.
- Cars, small boats, gulls, chimney smoke, lit windows and a lighthouse that flashes.
- Only the nearest town is drawn in detail. It is built over many frames, 2 ms in each, and the others are simple.

The speed rules of section 9 hold: 60 fps on Automatic, at most 250 draw calls, less than 20 MB to download.
Measured at High in a harbour, against milestone 12: 122 draw calls instead of 90, 907,000 triangles instead of
577,000, and about 15 to 20 percent more time for each frame on a computer without a graphics chip. The download is 1.1 MB.

## 13. Cleaner interface (built in milestone 14)

The rules and functions stay. This is about finding them faster and seeing more of the sea.

- **One look.** One set of colours, five text sizes, and the same buttons, fields, cards, lists and icons in every
  panel. `src/style.css` holds them all, and `src/ui/dom.ts` the parts panels are made of.
- **At sea.** One card at the top left shows money, ship, speed, cargo and where the ship is going. Weapons appear
  only with something to aim at within 10 km, a target chosen, or something coming. The damage button appears
  only when there is damage. Everything else is in the menu.
- **Within reach.** The buttons for pausing, time, messages, map and menu lie along the lower edge between the thumbs.
  Upright, panels stand on the lower edge too.
- **Fleet map.** The map fills the screen; one finger moves it, two change its size. Eight sections stand at the side
  (below, when upright) and never wrap: Ships, Harbours, Routes, Property, Companies, Council, Contracts, Messages.
  Their lists and pages slide in over the map and can be put away. Long lists can be searched and sorted.
- **Shipyard.** Filter by job, price and the harbours a ship must fit, and sort. Two ships can be set side by side, with
  the better figure marked. The nearest yard builds a ship unless another is chosen.
- **Trading.** The best trip from here comes first, with its profit after fuel and dues. It is the one that
  earns most for the time it takes, by the prices last seen, and allows for prices falling as more is sold.
  Three others stand below it. One tap buys, the next sets sail, and on arrival one tap sells everything.
- **Messages.** Everything that happened is kept in a list of the last 80, also after a reload. Important ones stay on
  the screen until tapped or closed. Tapping one goes to the ship or harbour it is about.
- **Settings.** Sorted into graphics, sound, time and weather, and the saved game.
- **Comfort.** Three text sizes. A warning always has a word or a sign as well as a colour, and on the map every kind of
  ship has a shape of its own.

| Common task | Taps |
|---|---|
| Buy the best cargo and set sail | 2 |
| Sell a cargo after docking | 1 |
| Send any ship to a harbour | Map, harbour, Send: 3 |
| Change to another ship | 2 |
| Buy a new ship from anywhere | Map, Buy a new ship, Buy: 3 |
| Open the routes, contracts or the council | 2 |
| Repair or rearm in harbour | 2 |
| Change a setting | 2 |

## 14. New weapons and their ships (built in milestone 15)

Every weapon is best at something and can be countered. Trials in `tests/new-weapons.test.ts` fire each one at a
ship with and without the defence named here.

| Weapon | Good for | Countered by |
|---|---|---|
| Autocannon, 2.6 km | Riddles small ships. Shoots at drones and missiles by itself | Staying out of range; large ships hardly notice it |
| Rocket battery, 7 km | Eight rockets at a time over a wide area, which frighten crews into surrender | Moving fast: it is inaccurate |
| Supersonic missile, 6.5 km | Interceptors stop only three in ten of what they reach | Foil dropped early, lasers, its short range |
| Cruise missile, 18 km | Reaches twice as far as other missiles, over land too | Slow: every defence has time |
| Railgun, 13 km | Goes through armour that other shells bounce off | 14 seconds between shots, and damage to the engine stops it |
| Laser, 4 km | Burns drones and missiles without using any ammunition | One target at a time; a fifth as strong in rain, fog and storm; smoke stops it |
| Heavy torpedo, 8 km | Opens twice as large a hole as an ordinary one | Noise decoys, and small torpedoes that stop torpedoes |
| Depth charges, 2.4 km | Submarines close by | Diving below the boundary at 60 m, where their depth is a guess; turning away fast |
| Mines | Closing off a stretch of sea | Minehunters always hear them; ships slower than 9 knots usually do |
| Drones, 14 km | Without a target they look for ships for ten minutes; with one they strike | Autocannons, lasers, jamming. Foil does nothing |
| Jammer, smoke floats | Halve the distance at which radar sees the ship, and can shake off a missile | Coming close. A jammer points only at the nearest warship |
| Boarding helicopter, 8 km | Takes a surrendered ship from a distance | Angry warships shoot it down; the next is ready after 20 minutes |

Officers use all of these by themselves, on your ships and on others.

**Twelve new warships to use them**

| Ship | Speed | Price ($) | Carries | What it is for |
|---|---|---|---|---|
| Gunboat | 30 kn | 150,000 | 2 autocannons | The first warship you can afford |
| Minehunter | 17 kn | 600,000 | Mine sonar, autocannon | Clearing mines safely |
| Torpedo boat | 40 kn | 700,000 | 4 heavy torpedoes | Fastest way to hit something large |
| Rocket ship | 27 kn | 800,000 | 2 rocket batteries | Scaring merchants and breaking up convoys |
| Minelayer | 22 kn | 1,100,000 | 30 mines, smoke | Blocking a passage |
| Stealth corvette | 34 kn | 2,400,000 | 8 supersonic missiles, jammer, smoke | Seen late by radar |
| Submarine hunter | 29 kn | 2,800,000 | Depth charges, the best sonar, helicopter | Finding and sinking submarines |
| Air defence destroyer | 31 kn | 5,000,000 | Laser, 36 interceptors | Guarding a convoy against missiles and drones |
| Missile submarine | 23 kn | 6,500,000 | 12 cruise missiles | Striking and vanishing |
| Railgun cruiser | 31 kn | 9,000,000 | Railgun, drones | Armoured targets at long range |
| Arsenal ship | 23 kn | 11,000,000 | 40 cruise missiles | The largest salvo, hardly any defence of its own |
| Aircraft carrier | 31 kn | 30,000,000 | 6 jets with 24 missiles | Ruling a large area, at a very high price |

**Work for a minehunter.** When you own one, the council marks a field of five old mines on the map every half
hour and pays $30,000 for each that is cleared. Old mines are duds and hurt nobody.

**The old rules stay.** Nobody attacks a player who has done nothing wrong. Companies and the navy never lay
mines, so the only live ones are yours, and they never harm your own ships. Mines cannot be laid within 1.8 km of
a harbour, and every harbour stays open to you. A ship hit by your mine counts as your crime. The navy may
buy submarine hunters, air defence destroyers and minehunters once it has paid for its older kinds, and it clears your
mines only if it owns a minehunter. Ammunition is free for you if you own a munitions works.

## 15. Many more ships (built in milestone 16)

24 more, which brings the game from 36 kinds to 60. Each has a job at which nothing else is better:
`tests/ships.test.ts` names that job and compares every ship with every other.

| Ship | Price ($) | Carries | Best at |
|---|---|---|---|
| Harbour barge | 80,000 | 1,200 t | The lowest price of all |
| Sailing freighter | 280,000 | 2,000 t | Never burns fuel |
| Cement carrier | 300,000 | 10,000 t of cement | Cement, unloaded in seconds, in every port |
| Timber carrier | 500,000 | 18,000 t of timber or steel | Timber for its price |
| Fast courier | 500,000 | 1,200 t of electronics, food or machinery | 36 knots, the fastest cargo |
| Livestock carrier | 650,000 | 6,000 t of animals | The only ship for them |
| Short-sea container ship | 800,000 | 15,000 t | The most containers, fastest, below a million |
| Heavy-lift ship | 900,000 | 14,000 t of machines, vehicles or steel | Machinery for its price |
| Chemical tanker | 1,000,000 | 16,000 t | The only ship for chemicals; takes fuel too |
| Fuel tanker | 1,100,000 | 34,000 t of refined fuel | Fuel for its price |
| Ore carrier | 3,000,000 | 100,000 t of coal or steel | A mountain of cargo at a modest price |
| Giant gas carrier | 5,500,000 | 50,000 t of gas | The most gas |
| Nuclear freighter | 9,000,000 | 30,000 t | Containers at 31 knots, without fuel |
| Ferry | 500,000 | 1,000 people | Passengers for its price |
| Fast ferry | 900,000 | 450 people | Passengers at 38 knots |
| Cruise ship | 6,000,000 | 4,000 people | The most passengers |
| Ocean liner | 9,000,000 | 2,600 people | The dearest tickets |
| Trawler | 180,000 | 300 t of its own catch | The cheapest way to fish |
| Factory trawler | 2,000,000 | 2,400 t, frozen | The catch never goes off |
| Fireboat | 350,000 | | Puts out fires aboard other ships at sea |
| Survey ship | 700,000 | | Charts the sea floor for a fee, and finds rich wrecks |
| Dredger | 1,200,000 | | Deepens a small harbour you own, so that larger ships fit |
| Repair ship | 1,500,000 | | Mends ships at sea, at half a harbour's price |
| Half-submersible ship | 3,000,000 | Another ship | Lifts a ship in trouble out of the water and carries it home |

- **Goods:** timber, chemicals, refined fuel, cement and livestock, with sawmills, chemical works, refineries,
  cement works and ranches that make them and can be bought or built like any other. Each harbour shows them on its
  quay. Every harbour still fills every ship that fits it, with every good.
- **Passengers** come aboard when a course is set and pay on arrival: for the distance, for speed and for comfort.
  There are always enough to fill any ship, but those who pay best go first. So fares on one passage fall when many have just
  travelled, and rise again within a quarter of an hour or so. That is what keeps them from being endless money.
- **Fishing** ships go out to grounds marked on the map, sell their catch and go out again by themselves. Grounds that are
  fished hard give less until the fish come back.
- **Containers on deck** match the cargo, on old ships and new: 10% of a full load shows 10% of the containers the
  deck can hold. They are loaded from the bottom up and spread along the ship, come aboard over a few seconds, and shells pass
  through where there are none. The same counts for other companies' ships, so what a victim carries can be seen from afar.
- **Companies** buy the new ships too, including those for passengers, each in its own pattern.
- **Patterns** over the hull colour (white band, bow stripes, dark below, yellow line, slanted bars), and three more upgrades:
  thrifty engine, larger crew and finer cabins.
- **Models** are made when a kind of ship first comes near, the nearest first, one at a time. That takes about 30 ms once.
  Until then its simple shape stands in. The game starts sooner than before, in spite of 60 kinds.
- **Autopilot:** when the harbour pilot leaves, the ship checks that the way on is clear of land and finds a new one
  if it is not. Small ships could be let go far along the coast and then cut a corner.

## 16. New sound (built, milestone 17)

It came last, so that each new weapon and ship got its sound once. There are 64 sounds.

- **Guns:** each calibre has its own voice, built from a sharp crack, the blast and a long rumble. Far away the
  flash comes first and the sound follows, dull and low. Reloading and turrets can be heard on your own ship.
- **Missiles and torpedoes:** launch, flight and a fly-past that changes pitch; a supersonic missile is heard only
  once it has passed. Close-in guns that roar, interceptors, lasers, railguns, rockets, mines, drones and
  helicopters. Torpedo motors are heard through sonar, and only once the ship has noticed the torpedo.
- **Hits:** different for steel, water, land and your own hull. Large explosions shake the picture a little, unless
  the device is set to less movement, and dull the other sounds for a moment.
- **Damage:** fire, rushing water, pumps, groaning steel, a ship breaking up and going down. Missiles, torpedoes,
  fire, flooding and everything else urgent each have their own alarm.
- **Ships and sea:** engines by size and kind, also those of ships passing by; bow waves, wind, rain, thunder,
  gulls, harbour noise, and a horn on leaving port, deeper the larger the ship.
- **Space:** sounds come from the left or right, echo off islands and are muffled under water.
- **Sped-up time:** sounds are thinned out rather than piling up.
- **Mixing:** separate volumes for combat, your ship, surroundings and buttons. While a warning sounds, the rest is
  turned down.
- **How it is made.** Every sound is computed from noise and tones when the game starts, beside the game so that the
  picture never waits for it. There are no recordings and nothing to download. Recordings free of copyright can
  replace single sounds later, if any turns out to sound better.
- **In the code:** `recipes.ts` makes the sounds, `cues.ts` decides what is heard, `mixer.ts` how it arrives and
  how many play at once, `sound.ts` plays it. All but the last work without a browser and are tested.
- Later: music.

## 17. Two nations across the ocean (planned, milestones 18 and 19)

![Sketch of the map: a Greek nation in the west, the present islands in the middle, a desert nation with a canal in the east](pictures/two-nations-sketch.jpg)

The sketch sets the shape and the side of each nation. The open sea between is made wider than drawn, so that crossing
it feels like crossing an ocean. All names and numbers here are first values, to be tuned by trial.

### The map
| | Greek nation | Desert nation |
|---|---|---|
| Working name | Hellenia | Sahran |
| Where | West | East |
| Size, from the sketch | About 24 km from north to south and 10 km wide | About 27 km from north to south and 10 km wide |
| Coast | Smooth in the west, a wide bay in the south-east | Small bays in the north-west, smooth elsewhere |
| Besides | Five smaller islands off its east coast, two in the north and three in the south | The "Suez" canal, straight across from west to east a little north of the middle |
| Harbours | Two very large, two ordinary, and small ones on two of the islands | Two very large in the west, one ordinary in the south, one at the eastern end of the canal and one on the east coast |

- **The ocean.** About 40 km of open water lie between the present islands and each nation, and about 100 km between
  the two. A freighter needs 80 minutes for the 40 km, or about 5 at 15x time; coast to coast takes about 3.5 hours, or
  14 minutes at 15x. A new **60x** speed is for open sea, and drops back by itself when something needs you.
- **Very large harbours** have 14 berths instead of 7, take every ship, and have a shipyard.
- **On the way:** lanes that other ships use too, bigger waves and weather of its own far out, and fuel that matters.
  A ship without enough for the trip says so before it leaves.
- **The fleet map** zooms from one harbour to the whole ocean, with a button for each of the three areas.

### How it looks
- **Greek nation:** temples with columns on the hills, a theatre and ruins, white houses with blue domes stepping down
  to the water, olive groves, cypresses, pale cliffs and clear turquoise shallows.
- **Desert nation:** dunes, bare rock and mesas, palms and green fields along the canal, flat-roofed towns with domes and
  minarets, oil fields, salt pans and warm haze.
- People, land use, lights at night and sounds of their own in both.

### The "Suez" canal
- Open to ships of every size, one lane each way, with pilots, lights, a control tower at each end and a slow speed.
- Ships bound for the east coast save the long way round the desert nation, 30 km or more. The map offers both ways, with
  time and cost.
- Every passage costs dues by the size of the ship. They go to the owner: the desert nation at first.
- **It can be bought**, for about $25 million and only with good relations. Then you collect the dues, set them within limits
  and pass free of charge. Companies and the nation go on using it, so what it earns follows real traffic.
- Like every harbour, it is **always open to you**, whoever owns it. Dues for you are never more than twice the normal amount.

### Longer trips pay more
What a harbour pays for goods is multiplied by how far they have come over the sea, measured from the harbour where they
were bought.

| Distance | Payout |
|---|---|
| Up to 20 km, as all trips today | 1x |
| 30 km | 1.5x |
| 45 km | 2x |
| 70 km | 2.5x |
| 100 km | 3x |
| 130 km and more | 4x |

- It rises smoothly in between, and **no trip pays less than it does today**.
- It counts for goods, passengers and contracts. Trip suggestions, the map and the trade window show it, for example
  "2x for distance".
- The aim: per hour at sea, a long trip earns 20 to 30% more than a short one with the same ship. If trials show that these
  numbers fall short of that, they go up.
- **No endless money.** A harbour pays the extra only for goods it does not make itself. Goods remember where they were bought,
  and goods bought and sold again start anew. Detours do not count, only the shortest way by sea.
- Companies get the same extra, so their ships cross the ocean as well.

### New goods
Olive oil, wine, marble and medicine from the Greek nation; cotton, dates, phosphate and glass from the desert nation. Both
need what the islands make, such as machinery, timber, steel and fresh food.

### A smaller navy
| | Today | Planned |
|---|---|---|
| Money at the start | $1.5 million | $0.4 million |
| Ships at the start | 6: 2 patrol ships, 2 frigates, destroyer, submarine | 3: 2 patrol ships, 1 frigate |
| Most ships it ever wants | 14 | 6, none larger than a destroyer |
| Income | All of the duty on cargo, and all fines | A quarter of both. The rest goes to the council |
| Most money it can save up | $10 million | $2 million |

- The council pays from its share for what the navy's money pays for now, such as the extra for sellers of one good.
- In old saved games the navy keeps its best six ships and sells the rest.
- It stays among the present islands. It does not follow you across the ocean.

### Diplomacy with the two nations (milestone 19)
The nations are **not companies**: they have no shares, cannot be bought up or go bankrupt, and have no seat on the council.
Each has a government with money of its own, from taxes, dues and land it sells, and things it wants.

- **Relations** from -100 to 100 with you, with each company and with each other, every change with its reason. They rise when
  you bring what the nation is short of, invest in it, keep contracts, help in an emergency or give gifts. They fall when you rob
  ships on their way to or from it, break contracts, or side against it.
- **Ranks** make it clear what relations bring: Stranger, Guest, Partner, Friend, Ally.

| Treaty | From | Effect |
|---|---|---|
| Trade treaty | Guest | Half the harbour dues, and 5% more for goods the nation needs |
| Land treaty | Guest | You may buy sectors |
| Canal pass | Partner, desert nation | A fixed price per day instead of dues |
| Landing rights | Partner | Airports there cost you half the fees (milestone 20) |
| Arms treaty | Friend | Military aircraft and air bases on its land (milestone 21) |
| Research treaty | Friend | Research costs 15% less (milestone 22) |
| Alliance | Ally | All of these, and the first choice of state contracts |

- **Events:** a drought, a harvest, a festival, a building boom or an earthquake changes what a nation needs for an hour or two.
- **State projects:** rebuilding a temple, a dam, a new town. Whoever brings the goods earns money and goodwill, and the result can be
  seen on the land afterwards.
- **The two nations with each other:** friendly or cool, which moves prices between them. You can mediate, or favour one.
- It gets its own page on the fleet map, Nations, beside Companies and Council.

### Sectors for sale (milestone 19)
- Each nation is divided into sectors, drawn on the map: nine in the Greek nation, and the five islands; ten in the desert nation,
  besides the canal. Each has a character, such as harbour town, farmland, oil, ruins, mountains or coast.
- A sector costs $2 to 15 million. It pays rent, makes building on it a quarter cheaper, and only its owner may add factories,
  harbours or airports there.
- **Everything can be bought but the capital's sector**, which stays with the government so that there is always somebody to deal with.
  Companies buy sectors too, a third of each nation at most, and sell them at a price.
- Visitors to ruins and beaches bring income, more when your cruise ships and aircraft carry them there.

### The old rules stay
- Nobody attacks a player who has done nothing wrong. The nations have no warships that hunt you. They answer with relations and dues.
- Only the escorts of the ship you attack become angry, and crimes far out at sea raise the wanted level as they do now.
- **All harbours stay open to you at all times**, in both nations too, and always completely fill your ships. Dues for you are at most
  twice the normal amount.
- Money stays the only currency. Relations are not spent.

### What changes in the code
- The simulation knows a square of 24 km today. It becomes about 170 by 50 km. Ways far out are found on a coarse grid, near land on
  today's fine one.
- The picture is drawn relative to the ship being watched, since graphics chips become inaccurate far from the middle of the map.
  Land, towns and harbours are made when you come near, away from the picture so that nothing stutters, and let go again.
- Saved games refer to harbours by number. Old games get the new harbours added, and harbours you built keep their place.
- Ships in an area nobody is watching are worked out in simpler steps, so that three areas cost little more than one.

## 18. Airplanes (planned, milestone 20)

### Aircraft of today, redone
The helicopters, the carrier's jets, the drones and the boarding helicopter get models as fine as the ships: cockpits, landing gear, control
surfaces and rotors that move, lights, heat haze and vapour trails, folded wings on deck, and your colours.

### Airports
| | Runway | Takes | Cost |
|---|---|---|---|
| Airstrip | 900 m | Propeller aircraft and helicopters | $0.8 million |
| Airport | 2 km | All but the largest jets | $4 million |
| Large airport | 3.2 km | Everything | $10 million |
| Seaplane dock | none | Seaplanes, in any harbour | $0.3 million |
| Air base | 2.5 km | Military aircraft (milestone 21) | $6 million |

- From the start, the larger islands have an airstrip or airport, the small ones an airstrip where the land allows, and each nation a large airport.
  You can build more on land you own or rent, and buy those there are.
- They have a tower, terminal, hangars, fuel tanks, lights at night and traffic on the ground. Runways lie on level ground, clear of hills.
- **Like harbours, airports are always open to you** and always completely fill your aircraft with the goods of that place.

### Aircraft
| Aircraft | Load | Range | For |
|---|---|---|---|
| Bush plane | 1 t | 40 km | The first and cheapest, from airstrips |
| Seaplane | 3 t | 60 km | Harbours without an airstrip |
| Cargo propeller plane | 8 t | 120 km | Fresh food and medicine between the islands |
| Heavy transport helicopter | 10 t | 40 km | Anywhere, even to a ship at sea |
| Passenger propeller plane | 50 people | 120 km | Short hops |
| Airliner | 180 people | any | Across the ocean |
| Small cargo jet | 20 t | any | Mail and electronics |
| Large cargo jet | 110 t | any | The most goods by air |
| Firefighting plane | water | 80 km | Fires on ships and land, for a fee |
| Business jet | 12 people | any | Few people who pay a lot |

- **Trading works as with ships:** buy, send, sell, or set a route and let it run. Aircraft are in the same fleet list, and are bought from
  anywhere with one button.
- **What is worth flying:** small, dear or perishable goods: electronics, medicine, fresh food, and two new ones, mail and flowers. Aircraft are ten to
  twenty times as fast as ships, but carry a hundredth and burn much more fuel. Bulk goods stay with ships.
- The payout for distance counts as well. Trials make sure that no aircraft earns more for its price than a good ship does.
- **Flying.** They take off, fly and land by themselves. You can watch from outside or from the cockpit, and take over in the air with
  three sliders: course, height and speed. Landing is always done for you.
- Weather matters: storms and fog delay and shake, but never bring an aircraft down by chance. An oil field makes fuel for aircraft free too.
- Companies fly as well, so the sky is not empty. Nobody attacks your aircraft if you have done nothing wrong.

## 19. Military aviation (planned, milestone 21)

### Aircraft
| Aircraft | Strength | Countered by |
|---|---|---|
| Light attack plane | Cheap, flies from airstrips; guns and rockets | Close-in guns, any fighter |
| Fighter | Rules the air, escorts others | Better fighters, long-range air defence |
| Naval strike fighter | Two anti-ship missiles, 30 km | Fighters, interceptors |
| Carrier fighter, in place of today's jet | Takes off from carriers | As the fighter, but carries less |
| Stealth fighter | Seen by radar only from close by | Infrared search, its price |
| Torpedo bomber | Heavy torpedoes from the air | Slow and low: every gun reaches it |
| Heavy bomber | 12 cruise missiles | Large on radar; needs an escort |
| Submarine hunting plane | Sonar buoys and light torpedoes | Any fighter |
| Radar plane | Shows everything within 60 km | Any fighter; must be guarded |
| Jamming plane | Halves the reach of enemy radar | Missiles that follow its jamming |
| Tanker plane | Keeps the others in the air | Any fighter |
| Armed drone | Stays for hours, costs little | Guns, lasers, jamming |
| Attack helicopter | From frigates and air bases, against small craft | Autocannons, short-range missiles |

- They fly in flights of two to four with orders as simple as for ships: patrol here, escort this, strike that, come home. They look after their own
  fuel and ammunition.
- Air combat uses the same rules as at sea: radar, missiles with limited reach, foil and flares, jamming.
- Weapons and fuel stay free with a munitions factory and an oil field.
- New ships for them: a light carrier, and a carrier with a catapult for the radar plane.

### Air defences as buildings
| Building | Reach | Against | Cost |
|---|---|---|---|
| Radar station | sees 50 km | Shows ships and aircraft on the map | $0.8 million |
| Anti-aircraft guns | 3 km | Drones, helicopters, missiles | $0.5 million |
| Short-range missiles | 9 km | Aircraft and missiles | $1.5 million |
| Long-range missiles | 35 km | Aircraft high up | $5 million |
| Laser station | 5 km | Drones and missiles, without ammunition; weak in rain | $3 million |
| Coastal missile battery | 20 km | Ships that attack yours | $3 million |

- You place them on islands and sectors you own, and round harbours and airports of yours. They protect your ships, aircraft and property in reach, and
  act by themselves, but only against those who are attacking you.
- Companies buy some for their own harbours. Theirs fire only at the aircraft and ships that are robbing or attacking one of their ships near by.
- They work together: a radar station gives the missiles their full reach.

### Rules
- Nobody attacks a player who has done nothing wrong, in the air as at sea, and **nobody ever attacks your buildings**.
- Only the escorts of the ship or aircraft you attack become angry. An escort may be a fighter that flies with it.
- Buildings cannot be bombed, yours or theirs, so that harbours and airports always stay open.
- The navy stays small. At most it gets two patrol planes, once it has paid for them.

## 20. Tech tree and the near future (planned, milestone 22)

### How research works
- The tree is a full-screen page with five branches: merchant ships, civil aviation, space, warships and weapons, and military aviation. Each
  branch has six to eight steps, about 35 in all.
- Research costs **money**, the only currency, and time: from $1 million and 10 minutes to $60 million and an hour. One project runs at a time,
  and one more for each **research centre** you build, up to three.
- Everything on the lists below can only be had through the tree. **Nothing that can be bought today is locked.**
- The shipyard and the aircraft list show them in grey with "Needs research" and a button that leads to the step.
- Some steps improve what you have: cleaner hulls that save fuel, faster loading, better radar.
- Companies may research the civil branches, slowly and with their own money. The navy researches nothing.

### Sub-orbital launchers
Modelled on ideas that launch companies are working on now: a large reusable rocket that carries freight from one place to another and lands upright.

- **Needs a launch site at both ends**, about $20 million each: on land you own, or a floating platform at least 3 km offshore.
- Up to 100 t, and about four minutes from any place on the map to any other. It lands on its engines, is refuelled and flies again after about
  20 minutes.
- A launch costs about $400,000 in fuel. That pays only for the dearest goods, urgent medicine and special contracts, over the longest ways.
- Steps in the tree: small launcher (10 t), large launcher (100 t), quicker turnaround, sea platform, passengers.
- You can watch the countdown, the launch, the arc over the ocean and the landing, from outside or on board. It carries freight and people and
  is not a weapon.

### Merchant ships and civil aircraft
| New | What it brings |
|---|---|
| Sail-assisted bulk carrier | Tall rigid sails: fuel for half the cost, more with a good wind |
| Ship without a crew | Lower running costs, and never needs its captain's attention |
| Nuclear container ship | Very fast with a full load, and no fuel |
| Hydrogen ferry | Quick, quiet, and liked by the nations |
| Submarine freighter | Out of sight of everyone, slow |
| Ground-effect freighter | Skims the waves at 200 knots with 60 t; cannot cross storms |
| Flying-wing cargo jet | 150 t for the fuel of 110 |
| Supersonic airliner | Few passengers, high fares across the ocean |
| Electric air taxi | Short hops between islands from a tiny pad |
| Cargo drone | Small loads by itself, day and night |
| Cargo airship | 60 t to places without a harbour or runway |

### Warships, military aircraft and weapons
| New | What it brings | Countered by |
|---|---|---|
| Hypersonic missile | Hard to stop, and far-reaching | New interceptors; foil and decoys; its price |
| Hypersonic interceptor | Stops them, two in three | Salvoes |
| Microwave weapon | Downs whole swarms of drones at once | Short reach; missiles are hardly harmed |
| Heavy laser | Twice the reach of today's | Rain, fog and smoke |
| Swarm of drones | Dozens at once | Microwaves, autocannons |
| Uncrewed escort boat | Cheap, and takes hits in place of others | Jamming |
| Large uncrewed submarine | Waits for days and listens | Submarine hunters |
| Drone carrier | 30 drones for a fraction of a carrier's price | Long-range missiles |
| Stealth cruiser | Large, and seen late | Radar planes |
| Next-generation fighter | Leads others and is seen last | Numbers, air defences close by |
| Companion drone | Flies with a fighter and carries its missiles | Jamming, guns |
| Stealth bomber | Strikes across the ocean | Short-range air defences |

The rule of milestone 15 holds: each is best at something, and each has a counter that works and can be had without research or one step earlier.
Nobody uses them against an innocent player.

## 21. Order and size of the second half of the plan

The distance payout, the smaller navy and the ocean come first, because aircraft and rockets need somewhere far to go. Sectors come
before airports, since airports need land. Military aircraft need air bases, and the tech tree comes last because it builds on
everything. The two nations are split into two milestones: the world first, then diplomacy and land. Each can be played and tested by itself.

## 22. Testing

| Area | Examples |
|---|---|
| Physics | Floats at design draft, rights itself after a knock, reaches rated speed, turning circle in range |
| Combat | Solver hits still and moving targets; each missile defence lowers the hits and a large salvo beats them; torpedoes can be outrun and decoyed; submarines are found only by sonar |
| Economy | No profit within one port; buying raises price; money is conserved; no endless money route |
| AI | Uses only detected contacts; two hours of traffic with no accidents; no attack without a crime |
| Piracy | Robbing pays once; a taken ship can be sailed home and sold; sinking loses the cargo; the navy comes and goes |
| Property and navy | Free supplies only with the right property; building costs and takes time; the navy never has more ships or ammunition than it paid for |
| Guide | Following it gives a first profit within five minutes |
| Whole game | Same seed gives the same state; save then load changes nothing |
| Graphics | Light changes without jumps and never comes from below; quality is given up in the right order; the drawn coast is the simulated coast; ship models have the simulated size, stay within their triangle limits and carry every gun on something solid |
| New ships | Each floats, steers and survives one open compartment; no ship is beaten by another at everything; towing, salvage, supply and helicopters do their work; upgrades keep a ship afloat and seaworthy |
| Companies | Every dollar a company has can be traced; no money from buying and selling shares straight back; robbing and sinking lower the price; dividends, control, merger, bankruptcy and auction; 20 hours without all companies going bankrupt or one owning everything, no harm to an innocent player and every harbour still filling ships |
| Politics | Relations follow deeds and state the reason; deals, votes and disputes change what you earn; buying and selling on the spot never pays; contracts pay once; at the worst relations, no attack on an innocent player and every harbour still open and filling ships |
| Second graphics round (planned) | A smoke trail is never longer than about one and a half ship lengths, at any time speed; limits on triangles, draw calls and download still hold |
| Interface | The best trip earns about what it promises; ships are filtered and compared rightly; important messages stay until seen and lead to what they name; weapons stay away until needed. Checked in a browser at seven sizes and three text sizes: every button is at least 44 pt, nothing overlaps or is cut off |
| Busy harbours | Twelve ships in and out of one harbour with no hull touching another; an hour of busy traffic in each of three worlds with one touch at most, and no fewer harbour calls; no ship turns on the spot; no two ships share a name |
| Piracy, level of danger | Only the escorts of the ship attacked react; one victim adds at most one wanted level, a robbery less than half |
| New weapons | Each has a counter that works; mines never harm anyone but by the player's doing; the navy uses only what it paid for; no attack on an innocent player |
| Many more ships | The same tests as for the ships of milestone 10, for all of them: afloat, turning, sinking, and every way between harbours. Containers on deck match the cargo to within half a container; fares fall when many travel; fish run short when too many are caught; each job at sea is done from start to end and survives saving |
| Sound | Every weapon and hit has its sound, and each calibre its own; side, distance, delay and echo are right; an unnoticed torpedo is not heard; never more than 18 single sounds at once, also in sped-up time, and a warning always gets through |
| Harbours | Every harbour completely fills every ship that fits it, with every good, ten times in a row; filling up with local goods raises the price by 30% at most |
| Two nations (planned) | Every harbour reaches every other, through the canal and round it; a round trip that sells back its own goods never pays; no trip pays less than before; per hour, a long trip beats a short one with the same ship; old games load with their harbours in place |
| Smaller navy (planned) | Never more than six ships or $2 million; no more than a quarter of duty and fines reaches it |
| Nations and sectors (planned) | Every change of relations states its reason; at the worst relations every harbour and the canal stay open and nobody attacks; rent and dues never make free money |
| Airplanes (planned) | Each takes off, lands and trades between all airports that fit it, in any weather; no aircraft beats good ships for its price; airports always fill aircraft |
| Military aviation (planned) | Every aircraft has a counter that works; air defences never fire first; buildings are never attacked |
| Tech tree (planned) | Nothing on the list can be had without research, and nothing of today is locked; each step can be reached; a launcher pays only for dear goods over long ways |

Tests run on every push. Only a passing build is published.

## 23. Milestones

| # | Contents | Done when |
|---|---|---|
| **1. At sea** (built) | Waves, buoyancy, steering, one warship, one cargo ship, working gun, touch controls, publishing | You can sail both ships and hit the cargo ship with the gun |
| **2. Trade** (built) | Map with land, 8 ports, autopilot, time speed-up, docking, goods, prices, buying and selling, buying ships, saving | You can go from the starter ship to a second ship by trading |
| **3. Damage** (built) | Compartments, flooding, fire, repair, sinking, more guns | Ships sink believably and can be saved |
| **4. Fleet** (built) | Strategic map, several ships, automatic routes, escorts, time controls | A 10-ship fleet runs itself |
| **5. Piracy** (built) | Other companies' ships, radar and contacts, raiding for profit, escorts, wanted level and navy | A merchant can be caught, robbed or taken and sold at a profit, and the navy answers |
| **6. Full combat** (built) | Missiles, torpedoes, sonar, submarines, countermeasures | Every weapon has a counter that works |
| **7. Finish** (built) | Sound, tutorial, balance, weather, offline play | A new player trades in the first five minutes without help |
| **8. Light, water and land** (built; speed on a real iPad still to be confirmed) | First, harbours that never run out. Then graphics test and settings, planar reflections, volumetric light, clouds, time of day, detailed terrain | Any ship can be filled in any harbour it fits, and Automatic holds 60 fps on your iPad after 20 minutes of play |
| **9. Ships up close** (built; speed on a real iPad still to be confirmed) | High-poly models, PBR materials, visible damage, particles moved by the graphics chip | The eight existing ships look right from 20 m away, and a battle with 20 ships holds 60 fps |
| **10. More ships** (built) | 16 new kinds, two new goods, towing, salvage, supply at sea, helicopters, upgrades, colours | Every ship is the best choice for some job |
| **11. Companies and shares** (built) | Companies with real money, ships and property, share trading, dividends, takeovers, bankruptcy | You can buy a company with what you earn, and its price follows what really happens to it |
| **12. Politics** (built) | Relations, agreements, disputes, council votes, contracts, news | A vote or a deal changes your profit, and no dispute leads to an attack on you or a closed harbour |
| **13. Graphics, second round** (built; speed on a real iPad still to be confirmed) | Funnel smoke put right first, then a button to buy new ships from anywhere. After that finer ships, islands, buildings and harbours | Smoke looks right at every time speed, a new ship can be bought in three taps with all your ships at sea, a harbour and an island look good from close by, and Automatic still holds 60 fps on your iPad |
| **14. Cleaner interface** (built) | One look everywhere, calmer view at sea, full-screen fleet map, better shipyard and trading, message list | Common tasks take three taps at most, in both orientations, and a new player still earns a profit within five minutes |
| **15. New weapons** (built) | 12 new weapons and 12 warships that use them | Every weapon is best at something, and every one has a counter that works |
| **16. Many more ships** (built) | 24 cargo, passenger, fishing and support ships, new goods, passengers, liveries | Every one of the 60 ships is the best choice for some job |
| **17. New sound** (built) | All sounds made anew, combat above all; direction, distance and echo; separate volumes | With your eyes closed you can tell what was fired, how far away, and from which side |
| **18. Across the ocean** (planned) | Smaller navy, distance payout, larger map, the Greek and the desert nation with large harbours, the "Suez" canal, new goods, 60x time | Crossing the ocean feels like a voyage and pays more per hour than a short trip, and your iPad still holds 60 fps in all three areas |
| **19. Nations and land** (planned) | Diplomacy with both nations, treaties, state projects, sectors, and the canal for sale | You can go from stranger to ally, own land in both nations and collect the canal's dues, and no harbour ever closes to you |
| **20. Airplanes** (planned) | Today's aircraft redone, ten civil aircraft, airstrips and airports, trade and passengers by air | An aircraft route runs by itself at a profit, and every aircraft is the best choice for some job |
| **21. Military aviation** (planned) | 13 military aircraft, air bases, air defences as buildings, two carriers | Every aircraft and every air defence has a counter that works, and no innocent player is attacked |
| **22. Tech tree and near future** (planned) | Research, sub-orbital launchers, near-future ships, aircraft and weapons | Each of the five branches is worth starting with, and a launcher carries goods across the map in minutes |

Trade comes second because it is the heart of the game and everything else is paid for by it.
Graphics come before the new ships so that each is modelled once, and companies must have real money
before there is anything to own shares in or argue about. In the second half, graphics come first again, for the
same reason. The interface follows, because it must have room for everything after it. Sound came last, so that
each new weapon and ship got its sound once.

## 24. Risks

| Risk | Answer |
|---|---|
| Ocean shading too slow on older iPads | Automatic quality, and Low as a setting |
| Many ships with full physics | Simple motion, with no buoyancy sums, beyond 3 km from the ship being watched |
| Real distances are dull | Compact map, time speed-up, automatic routes |
| Safari clears saved games | Saves can be exported and loaded as a file |
| New graphics too slow or too hot on iPad | Graphics test on the real device first, one effect at a time, and settings that give way by themselves |
| Detailed models make the download large | Made in code where possible, 20 MB limit, loaded while the game already runs |
| Shares become a money machine | Price gap, prices that move as you buy, tests that search for free money |
| Sixty kinds of ship become a confusing list | Filters, comparison and a stated job for each ship; the interface is redone first |
| New weapons upset the balance | Trials against every defence, as with missiles, before prices are set |
| Politics feels random or unfair | Every change states its reason, and every harbour always stays open to the player |
| A much larger map is slow or uses too much memory on iPad | Only the area being watched is drawn in full; land is made and let go as you travel; the graphics test gets a place in each nation |
| Ocean crossings are boring | 60x time, lanes with other ships, weather, contracts on the way, and everything runs by itself |
| The distance payout becomes a money machine | Extra only for goods the harbour does not make, distance by the shortest way, tests that search for free money |
| Aircraft or rockets make ships pointless | Tiny loads and dear fuel; trials compare profit for the price before prices are set |
| Too many pages and lists | Each new system gets one page on the fleet map and stays out of sight until it matters |
