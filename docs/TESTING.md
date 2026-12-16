# In-game test list (Phase 1)

Import `RollerCoasters_vX.Y.Z.mcaddon` (from `releases/`, `npm run package`, or the Build workflow's artifact on GitHub), then create a **Creative** test world with both packs active. Find the blocks in the Construction tab or search "Coaster".

## 1. Ground track
- [ ] Place one Track block alone: it lights up in a color.
- [ ] Extend it in a line: every new block takes the same color.
- [ ] Start a second line away from the first: it gets a different color.
- [ ] Join the two lines with one block: the newer line switches to the older line's color.
- [ ] Place a block next to the middle of a line: it stays dark with a red puff.
- [ ] Close a loop: sparkle wave runs around it, chime plays, every block glows brighter.
- [ ] Break one block of the loop: glow turns off. Put it back: glow returns.
- [ ] Leave and rejoin the world: colors and glow are still right.

- [ ] Crossing: lay a track up to another track, stack a block on top of the other track, and carry on the far side. The stacked block takes the colour of the track it belongs to.

## 2. Station and build
- [ ] Place a Station next to an unfinished line: it pops back out with a message.
- [ ] Place a Station next to a glowing loop: track appears 3 blocks up on oak planks, and the ground track turns into the bottoms of oak fence posts.
- [ ] A three-car train appears at the Station right away.
- [ ] Corners: the curved rail texture lines up with the straight pieces. *(If corners look rotated, tell me which way.)*
- [ ] Hills: Up/Down slopes tilt the right way, running both east-west and north-south.
- [ ] Hills: a wooden wedge fills the space under each slope, so no rail floats over a gap.
- [ ] A loop with more Ups than Downs gives a clear message instead of building.
- [ ] Figure-eight with a crossing: with 3+ Up blocks before the crossing, the upper track passes over the lower one and the train rides under it. The upper track sits on an oak slab deck, and riders on the lower track don't clip it. With fewer, the Station says how many more Up blocks are needed.

## 3. Ride (this is the big unknown)
- [ ] Walk up to the Station: the action bar says to climb into a car.
- [ ] Climb into a car: the countdown starts. (Using the Station also seats you.)
- [ ] Countdown shows, then the train moves smoothly round the track.
- [ ] Motion: smooth, or jittery? Please describe or record a clip. Try in single player first.
- [ ] Cars face the way they're going, and tilt nose-up on climbs and nose-down on drops. *(If the tilt is reversed, tell me.)*
- [ ] Speed builds on drops and boosters, slows on climbs.
- [ ] Train brakes and stops at the Station after one lap. Use the Station again to ride again.
- [ ] A friend can board the other cars during the countdown.

## 4. Teardown
- [ ] Break the Station: built track, planks, fences and cars disappear, and the coloured ground track blocks come back (still glowing).
- [ ] Break a rail, a plank or a fence post instead: same result.
- [ ] Place the Station again: the coaster rebuilds.
- [ ] Station problems: place a Station next to an unfinished loop, a loop with unequal Up/Down, an Up on a corner, and a loop with a block in the way. Each time the Station comes back, chat explains the fix, and the problem blocks get red smoke columns and angry puffs for about 15 seconds.
