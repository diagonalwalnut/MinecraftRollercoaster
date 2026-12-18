import { CommandPermissionLevel, GameMode, ItemStack, Player, system, world } from "@minecraft/server";
import { STATION } from "./mc/ids";
import { describeGround, groundKind, onGroundBroken, onGroundPlaced } from "./mc/layout";
import { buildCoaster, coasterAt, coasterAtStation, setOnBuilt, tearDownCoaster } from "./mc/coaster";
import { cycleView, parkTrain, removeTrain, startTrains, useStation } from "./mc/train";
import { markProblems, resolvePermutation, tell } from "./mc/util";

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
      tell(player, `§c${error.message}`);
      markProblems(dim, error.at);
    }
  }
});

world.afterEvents.playerBreakBlock.subscribe((ev) => {
  const { block, player } = ev;
  const dim = block.dimension;
  const pos = block.location;
  const typeId = ev.brokenBlockPermutation.type.id;

  // Breaking any part of a built coaster (Station, rail, planks, fence posts) takes the whole
  // coaster down and puts the ground track blocks back.
  const coaster = coasterAt(dim, pos);
  if (coaster) {
    removeTrain(coaster);
    tearDownCoaster(dim, coaster, player);
    return;
  }

  if (groundKind(typeId)) onGroundBroken(dim, pos);
});

// Using the Station boards the train and starts the launch countdown.
const lastUse = new Map<string, number>();
world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
  const { block, player } = ev;
  // Tapping a ground track block with an empty hand says what it's joined to.
  if (groundKind(block.typeId) && !ev.itemStack && ev.isFirstEvent) {
    tell(player, describeGround(block.dimension, block.location));
    return;
  }
  if (block.typeId !== STATION) return;
  // Holding use can fire repeatedly; only act every half second per player.
  const now = system.currentTick;
  if ((lastUse.get(player.id) ?? -100) > now - 10) return;
  lastUse.set(player.id, now);
  // Sneak + use switches how the ride looks (the upside-down options for loops).
  if (player.isSneaking) {
    cycleView(player);
    return;
  }
  const coaster = coasterAtStation(block.dimension, block.location);
  if (!coaster) {
    tell(player as Player, "This Station isn't connected to a coaster. Break it and place it next to a glowing loop.");
    return;
  }
  useStation(coaster, player);
});

// A new coaster gets its train parked at the Station straight away, so the cars are easy to find.
setOnBuilt(parkTrain);
startTrains();

// /rc:rideview does the same as sneak + use on a Station: switch how the ride looks.
system.beforeEvents.startup.subscribe((ev) => {
  ev.customCommandRegistry.registerCommand(
    {
      name: "rc:rideview",
      description: "Switch how coaster rides look on loops (normal, hidden rider, loop camera)",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin) => {
      const player = origin.sourceEntity;
      if (player instanceof Player) system.run(() => cycleView(player));
      return undefined;
    },
  );
});
