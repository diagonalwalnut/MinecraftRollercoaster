# Roller Coasters for Minecraft Bedrock

Lay out a coaster on the ground with special track blocks, close the loop, add a Station, and ride.

## How to play

1. **Lay out.** Place **Coaster Track** blocks on the ground. Each separate stretch gets its own color. A block only lights up when it touches the end of a stretch, and two stretches that join take the color of the older one.
2. **Hills and speed.** Mix in **Coaster Up** and **Coaster Down** blocks. Each one moves the built track one block up or down. Each Down block adds 0.25x speed (up to 2x), each Up block takes away 0.25x (down to 0.5x), and flat track slowly brings speed back to 1x. **Coaster Booster** blocks (or a vanilla powered rail in the layout) add speed like a Down block, without changing height.
3. **Close the loop.** When the track connects back to its start, a sparkle wave runs around it in the ride direction, a chime plays, and the whole loop glows.
4. **Add a Station.** Place a **Coaster Station** right next to a flat Track or Booster block of a glowing loop. The coaster is built 3 blocks above the ground on supports.
5. **Ride.** Use (right-click) the Station to board. The train launches after a 3-second countdown and stops back at the Station after one lap. Others can climb into the cars during the countdown. Sneak to get off.
6. **Tear down.** Break the Station (or any ground block of the loop) to remove the built coaster. The ground layout stays.

Rules worth knowing:

- The ride goes in the order you laid the first stretch.
- The number of Up blocks must equal the number of Down blocks, and Up/Down blocks must be on straight track.
- A block placed next to the middle of a stretch stays dark, because coasters can't branch.

## Development

Requires Node 22.

```
npm install
npm test            # unit tests for the track, course and speed logic
npm run typecheck
npm run package     # builds dist/RollerCoasters.mcaddon
npm run gen         # regenerate block JSON and textures (output is committed)
```

- `src/core/` is pure logic with no Minecraft imports: segments and colors, the course compiler (heights, pieces, ride path) and the speed rules.
- `src/mc/` is the Minecraft side: block events, saving, building and tearing down, and the train.
- `packs/RollerCoasterBP` and `packs/RollerCoasterRP` are the behavior and resource packs.
- Only stable `@minecraft/server` APIs are used, so the add-on stays Marketplace-eligible.

See [docs/TESTING.md](docs/TESTING.md) for the in-game test list.
