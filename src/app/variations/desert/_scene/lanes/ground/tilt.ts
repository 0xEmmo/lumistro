/*
 * DeviceOrientation, read safely. On iOS 13+ the browser only reports motion after DeviceOrientationEvent
 * .requestPermission() is called inside a user gesture, so the sensor waits for one (any tap or click: the first tap on
 * the sand, "Call the worm", the sound button). Everywhere else it listens straight away. Where motion is unavailable
 * or blocked (desktops, sandboxed frames such as the Claude artifact viewer) no events arrive and nothing happens:
 * no prompts, no errors.
 */

type PermissionFn = () => Promise<"granted" | "denied" | "default">;
type GestureHook = (fn: (e: Event) => void) => () => void;

export type TiltStatus = "off" | "unsupported" | "waiting" | "asking" | "listening" | "denied";

const MEMO_KEY = "dd-tilt";

function readMemo(): string | null {
  try {
    return window.sessionStorage.getItem(MEMO_KEY);
  } catch {
    return null;
  }
}

function writeMemo(v: string) {
  try {
    window.sessionStorage.setItem(MEMO_KEY, v);
  } catch {
    /* storage blocked: we just ask again next visit */
  }
}

export class TiltSensor {
  status: TiltStatus = "off";
  /** Latest reading in degrees, aligned to the screen: x rolls right, y pitches the top edge toward the user. */
  readonly raw = { x: 0, y: 0 };
  /** Clock seconds of the latest reading (performance clock), or -Infinity. */
  lastReading = -Infinity;
  /** Readings received. */
  readings = 0;
  /** Clock seconds when listening began. */
  listeningSince = -Infinity;
  private onGesture: GestureHook;
  private offGesture: (() => void) | null = null;
  private disposed = false;

  constructor(onGesture: GestureHook) {
    this.onGesture = onGesture;
  }

  start() {
    if (this.status !== "off") return;
    if (typeof window === "undefined" || typeof window.DeviceOrientationEvent === "undefined") {
      this.status = "unsupported";
      return;
    }
    const ask = (window.DeviceOrientationEvent as unknown as { requestPermission?: PermissionFn }).requestPermission;
    if (typeof ask === "function") {
      if (readMemo() === "denied") {
        this.status = "denied";
        return;
      }
      this.status = "waiting";
      this.offGesture = this.onGesture(this.onUserGesture);
      return;
    }
    this.listen();
  }

  /** Runs synchronously inside the browser's gesture, which iOS requires for the permission prompt. */
  private onUserGesture = (e: Event) => {
    if (this.status !== "waiting" || e.type === "keydown") return;
    this.dropGesture();
    const ask = (window.DeviceOrientationEvent as unknown as { requestPermission?: PermissionFn }).requestPermission;
    if (typeof ask !== "function") {
      this.listen();
      return;
    }
    this.status = "asking";
    let p: Promise<string>;
    try {
      p = ask.call(window.DeviceOrientationEvent);
    } catch {
      this.status = "denied";
      return;
    }
    p.then(
      (r) => {
        if (this.disposed) return;
        if (r === "granted") {
          writeMemo("granted");
          this.listen();
        } else {
          writeMemo("denied");
          this.status = "denied";
        }
      },
      () => {
        if (!this.disposed) this.status = "denied";
      },
    );
  };

  private dropGesture() {
    this.offGesture?.();
    this.offGesture = null;
  }

  private listen() {
    if (this.disposed) return;
    this.status = "listening";
    this.listeningSince = performance.now() / 1000;
    window.addEventListener("deviceorientation", this.onOrientation);
  }

  private onOrientation = (e: DeviceOrientationEvent) => {
    const beta = e.beta;
    const gamma = e.gamma;
    if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    let angle = 0;
    try {
      angle = window.screen?.orientation?.angle ?? Number((window as unknown as { orientation?: number }).orientation ?? 0);
    } catch {
      angle = 0;
    }
    angle = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
    let x = gamma;
    let y = beta;
    if (angle === 90) {
      x = beta;
      y = -gamma;
    } else if (angle === 180) {
      x = -gamma;
      y = -beta;
    } else if (angle === 270) {
      x = -beta;
      y = gamma;
    }
    this.raw.x = x;
    this.raw.y = y;
    this.lastReading = performance.now() / 1000;
    this.readings++;
  };

  dispose() {
    this.disposed = true;
    this.dropGesture();
    window.removeEventListener("deviceorientation", this.onOrientation);
    this.status = "off";
  }
}
