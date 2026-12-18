# Roller Coasters for Minecraft Bedrock

Lay out a coaster on the ground with special track blocks, close the loop, add a Station, and ride.

## How to play

1. **Lay out.** Place **Coaster Track** blocks on the ground. Each separate stretch gets its own color. A block only lights up when it touches the end of a stretch, and two stretches that join take the color of the older one.
2. **Hills and speed.** Mix in **Coaster Up** and **Coaster Down** blocks. Each one moves the built track one block up or down. Each Down block adds 0.25x speed (up to 2x), each Up block takes away 0.25x (down to 0.5x), and flat track slowly brings speed back to 1x. **Coaster Booster** blocks (or a vanilla powered rail in the layout) add speed like a Down block, without changing height.
3. **Loop-de-loops.** Put **Coaster Loop** blocks in a straight row, at least 8 of them. Each row becomes one vertical loop, and a longer row makes a bigger loop (8 blocks make a loop about 7 blocks tall). The loop comes back down one block to the right of the row and steps back into line at its end, so keep that side clear. For two loops in a row, put another block between them; Loop blocks that touch are always one loop. A row shorter than 8 is built as plain track.
4. **Close the loop.** When the track connects back to its start, a sparkle wave runs around it in the ride direction, a chime plays, and the whole loop glows.
5. **Add a Station.** Place a **Coaster Station** right next to a flat Track or Booster block of a glowing loop. The coaster is built 3 blocks above the ground. The rails sit on oak planks, held up by oak fence posts, and the ground track blocks turn into the bottoms of those posts. A three-car train appears at the Station.
6. **Ride.** Climb into a car (use / right-click it), or use the Station to be seated. The train launches after a 3-second countdown and stops back at the Station after one lap. Others can climb into the cars during the countdown. Sneak to get off, and use the Station to ride again. **Ride view:** the game can't turn a player upside down, so sneak and use the Station (or type `/rc:rideview`) to pick how loops look: *Normal* (you stay upright while the car turns over), *Hidden rider* (you turn invisible and a drawn rider goes upside down in the car), or *Loop camera* (your view watches the train go round from the side).
7. **Tear down.** Break the Station or any part of the built coaster (rail, planks or a fence post). The whole coaster disappears and the coloured ground track blocks come back, ready to build again.

Rules worth knowing:

- **Crossing over another track:** stack a track block on top of the other track's block where they cross. Track connects to blocks beside it on the same level or one block up or down, so the stacked block joins the track on either side. The upper track must end up at least 3 blocks above the lower one there, so put Up blocks before the crossing (and Down blocks after). If it's too low, the Station tells you how many more Up blocks you need. The block underneath must be a track block of the lower track (not dirt or stone), and both tracks run straight through the crossing, one north-south and the other east-west.
- **Check a block:** tap a ground track block with an empty hand to see its colour, how many blocks its stretch has, whether it's a complete loop, and which blocks it's joined to.
- **Dark blocks rejoin on their own.** If a block was left dark (for example because the track joined up somewhere you didn't mean), breaking the wrong block lets the dark ones connect again.

- The ride goes in the order you laid the first stretch.
- The number of Up blocks must equal the number of Down blocks, and Up/Down blocks must be on straight track.
- A block placed next to the middle of a stretch stays dark, because coasters can't branch.

## Download

The newest version is always at [diagonalwalnut.com/download/roller-coasters](https://diagonalwalnut.com/download/roller-coasters/), which points at [`releases/latest/download/RollerCoasters.mcaddon`](https://github.com/diagonalwalnut/MinecraftRollercoaster/releases/latest/download/RollerCoasters.mcaddon). Prebuilt files for the current version are also committed in [`releases/`](releases/): `RollerCoasters_vX.Y.Z.mcaddon` imports both packs, and the `.mcpack` files are the packs separately.

**Windows:** double-click the `.mcaddon`. Then turn on *Roller Coasters* under Behavior Packs and Resource Packs for your world. No experiments needed. **Consoles and Realms:** set the world up on a PC, upload it to a Realm, and play it on your console.

## Versioning and releases

The version lives in `VERSION` and shows in each pack's description in Minecraft's pack list (*Version 0.1.0. ...*). In-game pack names never change, because a new name makes Minecraft treat it as a different add-on; only the download file names carry the version.

To release: bump `VERSION` in your PR and run `npm run release`, which stamps the version into both manifests and rebuilds the files in `releases/`. When the PR merges to `main`, the Release workflow builds and publishes GitHub Release `vX.Y.Z` with the files attached, including the fixed-name `RollerCoasters.mcaddon` that the website links to. If `VERSION` was not bumped, no new release is made.

## Development

Requires Node 22.

```
npm install
npm test            # unit tests for the track, course and speed logic
npm run typecheck
npm run package     # stamps VERSION into the manifests and builds dist/RollerCoasters_vX.Y.Z.mcaddon (+ .mcpack files)
npm run release     # same, and copies the files into releases/ for committing
npm run gen         # regenerate block JSON and textures (output is committed)
```

- `src/core/` is pure logic with no Minecraft imports: segments and colors, the course compiler (heights, pieces, ride path) and the speed rules.
- `src/mc/` is the Minecraft side: block events, saving, building and tearing down, and the train.
- `packs/RollerCoasterBP` and `packs/RollerCoasterRP` are the behavior and resource packs.
- Only stable `@minecraft/server` APIs are used, so the add-on stays Marketplace-eligible.

See [docs/TESTING.md](docs/TESTING.md) for the in-game test list.
