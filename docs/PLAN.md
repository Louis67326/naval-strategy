# Naval Strategy: game plan

A modern naval strategy game for iPad Safari. You start with a cargo ship, buy goods at
one port, sell them for more at another, and use the profit to build a bigger merchant
fleet and the warships that protect it.

**Status:** milestones 1 to 4 are built. Everything else here is a design, and its numbers are
starting values to tune by playing.

## 1. Principles

- **One currency: money.** No premium currency, research points, crew points or materials.
- **Trade pays for everything.** Selling cargo is the normal source of income. Warships
  cost money to buy, arm and repair; they earn nothing except by keeping trade alive.
- **Real physics, readable controls.** Ships have weight and momentum, but every action
  works with one thumb or one tap.
- **60 fps on iPad.** Visual quality gives way before the frame rate does.

## 2. Architecture

```
src/sim/      Rules and physics. Plain TypeScript: no Three.js, no browser APIs.
src/render/   Three.js. Reads simulation state, never changes it.
src/ui/       Touch input and HUD. Sends commands to the simulation.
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
| Render, CPU | 4 ms | Under 100 draw calls; merged and instanced geometry |
| Render, GPU | 9 ms | One ocean mesh, one shadow map, automatic resolution scaling |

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
Water pushes the hull sideways in a turn, which slows it and heels it outward.

**Later:** weather that changes by region, currents, shallow water and grounding, harbour
tugs, and a cargo load that changes draft and handling.

## 4. Combat

### Guns
The player picks a target; fire control works out lead, drop and own-ship motion. The
turret has a real turning speed, firing arc and reload. Shells are simulated in flight with
air drag. Later: several turrets, shell types (high explosive, armour piercing,
anti-aircraft) and close-in guns that shoot at missiles.

### Missiles
Launch on a bearing or a radar track, cruise low, then switch on a seeker. The defender
has layers: long-range interceptor, close-in gun, decoys, jamming. Salvo size against
interceptor count is the main decision. Missiles are costly, so firing them matters.

### Torpedoes
Run at a set depth and speed on a limited battery. Wire-guided until the wire breaks, then
homing. They explode under the keel: few hits, severe flooding. Countered by noisemakers,
turning away and speed.

### Radar
- Range is limited by the horizon: `4.12 * (sqrt(antenna height) + sqrt(target height))`
  km, heights in metres. Tall ships see and are seen further.
- Detection depends on range, target size and sea state.
- Transmitting reveals you: passive receivers hear a radar well beyond its own range.
- Results are **tracks** with position error and age, not perfect knowledge. Unidentified
  contacts must be classified before you know whether they are merchants.

### Sonar
- Passive: silent, gives a bearing only. Crossing bearings over time gives a position.
- Active: gives range, but tells everyone where you are.
- Own speed deafens it. A temperature layer hides submarines below it.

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

You own the cargo you carry. If the ship sinks, the cargo and the money in it are gone;
that is what makes escorts worth buying.

### Ports
Eight ports on six islands, on a map about 20 km across. The first idea of 60 km made every
trip over an hour; now a coaster's trip is about 20 minutes, or under 2 at 15x time. Each
port has goods it produces (cheap), goods it consumes (dear) and a berth size limit; three
have shipyards. Docking means being inside the ring of buoys below 3 knots. Ships in harbour
get help from tugs, because a rudder does little at low speed.

Later: loading time in proportion to cargo, and repairs.

### Goods
| Good | Base price per tonne | Character |
|---|---|---|
| Grain | 40 | Bulk, steady, good first cargo |
| Coal | 55 | Bulk, heavy |
| Crude oil | 90 | Needs a tanker |
| Steel | 140 | Heavy |
| Vehicles | 420 | Needs a large hull |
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
| Patrol ship | none | 26 kn | 500,000 |
| Frigate | none | 29 kn | 1,800,000 |
| Destroyer | none | 32 kn | 4,000,000 |
| Submarine | none | 24 kn | 3,500,000 |

The submarine arrives with the full combat milestone; the rest can be bought
now. Running costs are fuel, later repairs and ammunition, all paid in money. Fuel never puts
you in debt. A player who docks with almost no money, no cargo and no order gets a $20,000
advance, so the game cannot be lost for good.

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
- Steering a ship by hand interrupts its route or escort; one button sends it back.
- Time can be paused or run at 5x, 15x or 30x. Ships nobody is watching are worked out ten times a
  second with simple physics.

## 7. Enemy AI

Three layers, each only using what its sensors detected. **The AI never cheats.**

1. **Strategic (every 30 s):** the enemy navy earns money from its own trade and chooses
   between raiding, patrolling, escorting and attacking ports, based on where it has
   recently seen valuable traffic.
2. **Group (every 2 s):** picks formation, search pattern and who transmits radar. Engages
   when expected gain beats expected loss; withdraws otherwise.
3. **Ship (every tick, cheap):** steering, collision avoidance, evading torpedoes, choosing
   weapons, damage control.

Roles: pirates in fast boats who board lone merchants near the coast; commerce raiders;
submarines on choke points; surface groups. Difficulty changes enemy budget, reaction time
and accuracy, never hidden information.

## 8. Controls

| Action | Touch |
|---|---|
| Look around | Drag on the sea |
| Zoom | Pinch |
| Choose target or aim point | Tap ship or sea |
| Speed / rudder | Sliders under the left thumb |
| Fire | Hold button under the right thumb |
| Fleet map | Fleet map button; tap a ship, then a port. Routes are made by tapping ports in order |

Buttons are at least 44 pt and clear of the iPad's rounded corners and home bar. The
strategic map can be paused or sped up.

## 9. Testing

| Area | Examples |
|---|---|
| Physics | Floats at design draft, rights itself after a knock, reaches rated speed, turning circle in range |
| Combat | Solver hits still and moving targets; later flooding, radar horizon, interception odds |
| Economy | No profit within one port; buying raises price; money is conserved; no endless money route |
| AI | Uses only detected contacts; 1-hour battles with no stuck ships |
| Whole game | Same seed gives the same state; save then load changes nothing |

Tests run on every push. Only a passing build is published.

## 10. Milestones

| # | Contents | Done when |
|---|---|---|
| **1. At sea** (built) | Waves, buoyancy, steering, one warship, one cargo ship, working gun, touch controls, publishing | You can sail both ships and hit the cargo ship with the gun |
| **2. Trade** (built) | Map with land, 8 ports, autopilot, time speed-up, docking, goods, prices, buying and selling, buying ships, saving | You can go from the starter ship to a second ship by trading |
| **3. Damage** (built) | Compartments, flooding, fire, repair, sinking, more guns | Ships sink believably and can be saved |
| **4. Fleet** (built) | Strategic map, several ships, automatic routes, escorts, time controls | A 10-ship fleet runs itself |
| **5. Enemies** | Pirates, raiders, radar and contacts, AI layers | Unescorted rich routes get attacked; escorts pay off |
| **6. Full combat** | Missiles, torpedoes, sonar, submarines, countermeasures | Every weapon has a counter that works |
| **7. Finish** | Sound, tutorial, balance, weather, offline play | A new player trades in the first five minutes without help |

Trade comes second because it is the heart of the game and everything else is paid for by it.

## 11. Risks

| Risk | Answer |
|---|---|
| Ocean shading too slow on older iPads | Automatic resolution now; fewer waves as a later fallback |
| Many ships with full physics | Simple motion, with no buoyancy sums, beyond 3 km from the ship being watched |
| Real distances are dull | Compact map, time speed-up, automatic routes |
| Safari clears saved games | Saves can be exported and loaded as a file |
