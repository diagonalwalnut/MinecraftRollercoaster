import { EasingType, Entity, EntityRideableComponent, Player, system, world } from "@minecraft/server";
import { DIR_VEC, PathSample, sampleCourse } from "../core/course";
import { brakingSpeed, easeSpeed, loopFactor, nextMultiplier } from "../core/speed";
import { CART, PLAYER_VIEW, PROP_FIGURES, PROP_PITCH } from "./ids";
import { Coaster, allCoasters, dimensionOf } from "./coaster";
import { blockAt, centre, tell } from "./util";

export const CARS_PER_TRAIN = 3;
/** Distance between linked cars, in blocks along the track. */
export const CAR_SPACING = 1.7;
const COUNTDOWN_TICKS = 60;
/**
 * The cart model turns about a point this far above its floor (the seat), and riders sit at that
 * same point. The cart is placed so that this point is SEAT_LIFT out from the rail along the
 * track's normal: on a loop the cart hangs on the inside of the rail and the rider stays in it.
 * Matches the body bone's pivot in rc_cart.geo.json (2.4 pixels).
 */
const SEAT_LIFT = 0.15;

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

/** Where the cart entity goes for a point on the path (see SEAT_LIFT). */
export function cartLocation(q: PathSample): { x: number; y: number; z: number } {
  const yaw = (q.yaw * Math.PI) / 180;
  const climb = (-q.pitch * Math.PI) / 180;
  const fx = -Math.sin(yaw);
  const fz = Math.cos(yaw);
  // Track normal: "up" tipped back by the climb angle. Straight down at the top of a loop.
  const nx = -fx * Math.sin(climb);
  const ny = Math.cos(climb);
  const nz = -fz * Math.sin(climb);
  return { x: q.x + nx * SEAT_LIFT, y: q.y + ny * SEAT_LIFT - SEAT_LIFT, z: q.z + nz * SEAT_LIFT };
}

/** Samples for each car this tick, lead car first. */
function placeCars(t: Train): PathSample[] {
  const { course } = t.coaster;
  return t.cars.map((car, i) => {
    const q = sampleCourse(course, t.s - i * CAR_SPACING);
    if (!car.isValid) return q;
    try {
      car.teleport(cartLocation(q), { rotation: { x: Math.max(-90, Math.min(90, q.pitch)), y: q.yaw } });
      const pitch = Math.round(q.pitch);
      if (car.getProperty(PROP_PITCH) !== pitch) car.setProperty(PROP_PITCH, pitch);
    } catch {
      // Car is in an unloaded chunk; it catches up next tick.
    }
    return q;
  });
}

// ---------- ride views (the upside-down test) ----------

/**
 * How the ride looks to a player. The game can't turn a player upside down, so these are the
 * options to compare on loops:
 * - normal: you stay upright in the cart while it flips around you.
 * - hidden: you are made invisible while riding, and a drawn rider in the cart flips with it.
 * - loopcam: on each loop the view swings out to the side and watches the train go round.
 */
export type RideView = "normal" | "hidden" | "loopcam";
const VIEWS: RideView[] = ["normal", "hidden", "loopcam"];
const VIEW_TEXT: Record<RideView, string> = {
  normal: "Normal: you stay upright in the car while it turns over on loops.",
  hidden: "Hidden rider: you turn invisible while riding and a drawn rider in the car goes upside down with it.",
  loopcam: "Loop camera: on each loop your view swings out to the side and watches the train go round.",
};

export function viewOf(p: Player): RideView {
  const v = p.getDynamicProperty(PLAYER_VIEW);
  return VIEWS.includes(v as RideView) ? (v as RideView) : "normal";
}

/** Sneak + use the Station: switch to the next ride view. */
export function cycleView(p: Player): void {
  const next = VIEWS[(VIEWS.indexOf(viewOf(p)) + 1) % VIEWS.length];
  p.setDynamicProperty(PLAYER_VIEW, next);
  tell(p, `Ride view: ${VIEW_TEXT[next]} Sneak and use the Station again to switch.`);
}

/** Players watching a loop from the side, and which loop. */
const loopCam = new Map<string, number>();

function endLoopCam(p: Player): void {
  if (!loopCam.has(p.id)) return;
  loopCam.delete(p.id);
  try {
    p.camera.clear();
  } catch {
    // player left
  }
}

/** Runs every tick while the train moves. */
function updateViews(t: Train, samples: PathSample[], tick: number): void {
  const { loops } = t.coaster.course;
  t.cars.forEach((car, i) => {
    if (!car.isValid) return;
    const ride = car.getComponent(EntityRideableComponent.componentId);
    const seated = ride?.getRiders() ?? [];
    let figures = 0;
    seated.forEach((r, seat) => {
      if (!(r instanceof Player)) return;
      const view = viewOf(r);
      if (view === "hidden") {
        figures |= 1 << seat;
        // Short effect, topped up while riding, so it wears off by itself if anything goes wrong.
        if (tick % 10 === 0) r.addEffect("invisibility", 40, { showParticles: false });
      }
      const q = samples[i];
      if (view === "loopcam" && q.loop !== undefined) {
        const loop = loops[q.loop];
        const side = DIR_VEC[loop.right];
        const away = loop.radius * 2 + 6;
        const location = { x: loop.centre.x - side.dx * away, y: loop.centre.y, z: loop.centre.z - side.dz * away };
        const first = loopCam.get(r.id) !== q.loop;
        loopCam.set(r.id, q.loop);
        try {
          r.camera.setCamera("minecraft:free", {
            location,
            facingLocation: { x: q.x, y: q.y + 0.5, z: q.z },
            easeOptions: first ? { easeTime: 0.5, easeType: EasingType.InOutSine } : { easeTime: 0.05, easeType: EasingType.Linear },
          });
        } catch {
          // camera not available
        }
      } else {
        endLoopCam(r);
      }
    });
    if (car.getProperty(PROP_FIGURES) !== figures) car.setProperty(PROP_FIGURES, figures);
  });
}

/** Ride over (or player got off): undo whatever the ride views changed. */
function resetViews(t: Train): void {
  for (const car of t.cars) {
    if (car.isValid && car.getProperty(PROP_FIGURES) !== 0) car.setProperty(PROP_FIGURES, 0);
  }
  for (const p of riders(t)) {
    endLoopCam(p);
    if (viewOf(p) === "hidden") p.removeEffect("invisibility");
  }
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
    const car = dim.spawnEntity(CART, cartLocation(q));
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
  const t = trains.get(c.record.id);
  if (t) resetViews(t);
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

let tickCount = 0;
function tick(): void {
  tickCount++;
  // A player who got off in the middle of a loop gets their own view back.
  if (loopCam.size > 0) {
    const aboard = new Set([...trains.values()].flatMap(riders).map((p) => p.id));
    for (const p of world.getAllPlayers()) if (loopCam.has(p.id) && !aboard.has(p.id)) endLoopCam(p);
  }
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
    // Loops: slower over the top, back to full speed at the bottom.
    const lift = sampleCourse(course, t.s).lift;
    t.s = Math.min(t.stopAt, t.s + t.speed * loopFactor(lift));
    const samples = placeCars(t);
    updateViews(t, samples, tickCount);
    if (t.s >= t.stopAt - 1e-6) {
      resetViews(t);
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
