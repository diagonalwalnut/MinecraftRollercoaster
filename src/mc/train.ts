import { Entity, EntityRideableComponent, Player, system } from "@minecraft/server";
import { sampleCourse } from "../core/course";
import { brakingSpeed, easeSpeed, nextMultiplier } from "../core/speed";
import { CART, PROP_PITCH } from "./ids";
import { Coaster, allCoasters, dimensionOf } from "./coaster";
import { blockAt, centre, tell } from "./util";

export const CARS_PER_TRAIN = 3;
/** Distance between linked cars, in blocks along the track. */
export const CAR_SPACING = 1.7;
const COUNTDOWN_TICKS = 60;
/** Cart model origin sits this far above the rail surface. */
const CART_LIFT = 0;

type TrainState = "boarding" | "running";

interface Train {
  coaster: Coaster;
  cars: Entity[];
  /** Distance of the lead car along the course. */
  s: number;
  speed: number;
  mult: number;
  lastCell: number;
  state: TrainState;
  countdown: number;
  /** Where the lead car stops (end of this lap). */
  stopAt: number;
  /** Climbing in starts the countdown. Off after a lap until everyone has got out. */
  autoLaunch: boolean;
}

const trains = new Map<number, Train>();

const coasterTag = (c: Coaster) => `rc:coaster_${c.record.id}`;

function placeCars(t: Train): void {
  const { course } = t.coaster;
  t.cars.forEach((car, i) => {
    if (!car.isValid) return;
    const q = sampleCourse(course, t.s - i * CAR_SPACING);
    try {
      car.teleport({ x: q.x, y: q.y + CART_LIFT, z: q.z }, { rotation: { x: q.pitch, y: q.yaw } });
      const pitch = Math.round(q.pitch);
      if (car.getProperty(PROP_PITCH) !== pitch) car.setProperty(PROP_PITCH, pitch);
    } catch {
      // Car is in an unloaded chunk; it catches up next tick.
    }
  });
}

function removeCars(c: Coaster): void {
  const dim = dimensionOf(c);
  for (const e of dim.getEntities({ type: CART, tags: [coasterTag(c)] })) {
    try {
      e.getComponent(EntityRideableComponent.componentId)?.ejectRiders();
      e.remove();
    } catch {
      // already gone
    }
  }
}

function spawnTrain(c: Coaster): Train {
  removeCars(c);
  const dim = dimensionOf(c);
  const cars: Entity[] = [];
  for (let i = 0; i < CARS_PER_TRAIN; i++) {
    const q = sampleCourse(c.course, -i * CAR_SPACING);
    const car = dim.spawnEntity(CART, { x: q.x, y: q.y + CART_LIFT, z: q.z });
    car.addTag(coasterTag(c));
    cars.push(car);
  }
  const t: Train = {
    coaster: c,
    cars,
    s: 0,
    speed: 0,
    mult: 1,
    lastCell: -1,
    state: "boarding",
    countdown: -1,
    stopAt: c.course.length,
    autoLaunch: true,
  };
  placeCars(t);
  trains.set(c.record.id, t);
  return t;
}

function seatPlayer(t: Train, player: Player): boolean {
  for (const car of t.cars) {
    const ride = car.getComponent(EntityRideableComponent.componentId);
    if (ride?.addRider(player)) return true;
  }
  return false;
}

/** Station used: spawn the train if needed, seat the player, and start the launch countdown. */
export function useStation(c: Coaster, player: Player): void {
  let t = trains.get(c.record.id);
  if (t && t.cars.some((car) => !car.isValid)) {
    trains.delete(c.record.id);
    t = undefined;
  }
  if (!t) t = spawnTrain(c);
  if (t.state === "running") {
    tell(player, "The train is running. Wait for it to come back to the Station.");
    return;
  }
  const riding = player.getComponent("minecraft:riding")?.entityRidingOn;
  if (!riding || !t.cars.includes(riding)) {
    if (!seatPlayer(t, player)) tell(player, "The train is full.");
  }
  if (t.countdown < 0) t.countdown = COUNTDOWN_TICKS;
}

/** Park an empty train at the Station (after a build, or after a world reload). */
export function parkTrain(c: Coaster): void {
  if (!trains.has(c.record.id)) spawnTrain(c);
}

export function removeTrain(c: Coaster): void {
  trains.delete(c.record.id);
  removeCars(c);
}

function riders(t: Train): Player[] {
  const out: Player[] = [];
  for (const p of dimensionOf(t.coaster).getPlayers()) {
    const on = p.getComponent("minecraft:riding")?.entityRidingOn;
    if (on && t.cars.includes(on)) out.push(p);
  }
  return out;
}

function tick(): void {
  for (const t of trains.values()) {
    if (t.cars.every((car) => !car.isValid)) {
      trains.delete(t.coaster.record.id);
      continue;
    }
    if (t.state === "boarding") {
      const aboard = riders(t);
      if (aboard.length === 0) t.autoLaunch = true;
      // Climbing into a parked car starts the countdown.
      if (t.countdown < 0 && t.autoLaunch && aboard.length > 0) t.countdown = COUNTDOWN_TICKS;
      if (t.countdown > 0) {
        if (t.countdown % 20 === 0) {
          for (const p of riders(t)) p.onScreenDisplay.setActionBar(`Launching in ${t.countdown / 20}...`);
        }
        t.countdown--;
      } else if (t.countdown === 0) {
        for (const p of riders(t)) p.onScreenDisplay.setActionBar("Go!");
        t.state = "running";
        t.countdown = -1;
        t.stopAt = t.s + t.coaster.course.length;
        t.mult = 1;
        t.lastCell = -1;
      }
      continue;
    }

    // Running: speed rules apply when the lead car enters a new cell.
    const { course } = t.coaster;
    const cell = sampleCourse(course, t.s).cell;
    if (cell !== t.lastCell) {
      t.mult = nextMultiplier(t.mult, course.cells[cell].kind);
      t.lastCell = cell;
    }
    t.speed = easeSpeed(t.speed, t.mult);
    const remaining = t.stopAt - t.s;
    // Brake into the station over the last few blocks.
    if (remaining < 6) t.speed = brakingSpeed(t.speed, remaining);
    t.s = Math.min(t.stopAt, t.s + t.speed);
    placeCars(t);
    if (t.s >= t.stopAt - 1e-6) {
      t.state = "boarding";
      t.speed = 0;
      t.s = t.s % course.length;
      t.stopAt = t.s + course.length;
      t.autoLaunch = false;
      for (const p of riders(t)) p.onScreenDisplay.setActionBar("Use the Station to ride again, or sneak to get off.");
    }
  }
}

/**
 * Every 2 seconds: park a train at any loaded Station that has none (a world reload forgets
 * trains), and remind nearby players how to ride.
 */
function upkeep(): void {
  for (const c of allCoasters()) {
    const dim = dimensionOf(c);
    if (!blockAt(dim, c.record.station)) continue; // not loaded
    let t = trains.get(c.record.id);
    if (!t || t.cars.some((car) => !car.isValid)) {
      trains.delete(c.record.id);
      t = spawnTrain(c);
    }
    if (t.state !== "boarding" || t.countdown >= 0) continue;
    const near = dim.getPlayers({ location: centre(c.record.station), maxDistance: 10 });
    const aboard = riders(t);
    for (const p of near) {
      if (!aboard.includes(p)) p.onScreenDisplay.setActionBar("Climb into a coaster car (use it) to ride");
    }
  }
}

export function startTrains(): void {
  system.runInterval(tick, 1);
  system.runInterval(upkeep, 40);
}
