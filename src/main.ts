import { GameMode, ItemStack, Player, system, world } from "@minecraft/server";
import { STATION } from "./mc/ids";
import { groundKind, layoutFor, onGroundBroken, onGroundPlaced } from "./mc/layout";
import { buildCoaster, coasterAtStation, coasterForSegment, tearDownCoaster } from "./mc/coaster";
import { removeTrain, startTrains, useStation } from "./mc/train";
import { resolvePermutation, tell } from "./mc/util";

world.afterEvents.playerPlaceBlock.subscribe((ev) => {
  const { block, player } = ev;
  const dim = block.dimension;
  const pos = block.location;

  const kind = groundKind(block.typeId);
  if (kind) {
    onGroundPlaced(dim, pos, kind);
    return;
  }

  if (block.typeId === STATION) {
    const error = buildCoaster(dim, pos, player);
    if (error) {
      // Refuse: take the Station back out and return it to the player.
      block.setPermutation(resolvePermutation("minecraft:air"));
      if (player.getGameMode() !== GameMode.Creative) {
        player.getComponent("minecraft:inventory")?.container?.addItem(new ItemStack(STATION, 1));
      }
      tell(player, `§c${error}`);
    }
  }
});

world.afterEvents.playerBreakBlock.subscribe((ev) => {
  const { block, player } = ev;
  const dim = block.dimension;
  const pos = block.location;
  const typeId = ev.brokenBlockPermutation.type.id;

  if (groundKind(typeId)) {
    // Breaking the ground track of a built coaster removes the coaster too.
    const seg = layoutFor(dim).segmentAt(pos);
    const coaster = seg ? coasterForSegment(dim, seg.id) : undefined;
    onGroundBroken(dim, pos);
    if (coaster) {
      removeTrain(coaster);
      tearDownCoaster(dim, coaster, player);
    }
    return;
  }

  if (typeId === STATION) {
    const coaster = coasterAtStation(dim, pos);
    if (coaster) {
      removeTrain(coaster);
      tearDownCoaster(dim, coaster, player);
    }
  }
});

// Using the Station boards the train and starts the launch countdown.
const lastUse = new Map<string, number>();
world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
  const { block, player } = ev;
  if (block.typeId !== STATION) return;
  // Holding use can fire repeatedly; only act every half second per player.
  const now = system.currentTick;
  if ((lastUse.get(player.id) ?? -100) > now - 10) return;
  lastUse.set(player.id, now);
  const coaster = coasterAtStation(block.dimension, block.location);
  if (!coaster) {
    tell(player as Player, "This Station isn't connected to a coaster. Break it and place it next to a glowing loop.");
    return;
  }
  useStation(coaster, player);
});

startTrains();
