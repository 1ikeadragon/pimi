import {
  Easing,
  withDelay,
  withTiming,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
} from "react-native-reanimated";

/** Spec curves: `out` for things arriving, linear for opacity. */
export const OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const STEP_MS = 220;
export const PEEK_MS = 200;
export const AGE_MS = 200;

/** Opacity of a live step by its place from the newest: the newest, one before, two before. */
export const AGE_OPACITY = [1, 0.72, 0.46] as const;

// These run on the UI thread as worklets: nothing here touches React state.

/** A step grows from 0 to its measured height while it fades in and rises 6px. */
export const stepEntering = (values: EntryAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 0, height: 0, transform: [{ translateY: 6 }] },
    animations: {
      opacity: withTiming(1, { duration: 200 }),
      height: withTiming(values.targetHeight, { duration: STEP_MS, easing: OUT }),
      transform: [{ translateY: withTiming(0, { duration: STEP_MS, easing: OUT }) }],
    },
  };
};

/** The step that falls out of the window shrinks away. */
export const stepExiting = (values: ExitAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 1, height: values.currentHeight },
    animations: {
      opacity: withTiming(0, { duration: STEP_MS }),
      height: withTiming(0, { duration: STEP_MS, easing: OUT }),
    },
  };
};

/** A peek opens in height first, its content fades in 60ms later. */
export const peekEntering = (values: EntryAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 0, height: 0 },
    animations: {
      opacity: withDelay(60, withTiming(1, { duration: 140 })),
      height: withTiming(values.targetHeight, { duration: PEEK_MS, easing: OUT }),
    },
  };
};

export const peekExiting = (values: ExitAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 1, height: values.currentHeight },
    animations: {
      opacity: withTiming(0, { duration: 140 }),
      height: withTiming(0, { duration: PEEK_MS, easing: OUT }),
    },
  };
};

export const REVEAL_MS = 200;
export const REVEAL_STAGGER_MS = 18;
export const REVEAL_ROWS = 10;
export const FINISH_MS = 150;
const REVEAL_WINDOW_MS = 400;

/**
 * Written by every user toggle (turn, group, step detail). A row that mounts within 400ms of a
 * click was inserted by that click and may play its reveal; a row scrolled in later sees a stale
 * stamp and mounts in its final state.
 */
let revealStamp = { at: 0, claimed: 0 };

export function markReveal(): void {
  revealStamp = { at: Date.now(), claimed: 0 };
}

/** Whether something mounting now was just opened by a click. Does not use up a stagger slot. */
export function isFreshReveal(): boolean {
  return Date.now() - revealStamp.at < REVEAL_WINDOW_MS;
}

/** The stagger delay for the next row opened by the last click, or null past the first ten. */
export function claimRevealDelay(): number | null {
  if (!isFreshReveal()) return null;
  const index = revealStamp.claimed++;
  return index < REVEAL_ROWS ? index * REVEAL_STAGGER_MS : null;
}

/** A row opened by a click fades in and rises 4px, one stagger step after the one above. */
export function revealEntering(delay: number) {
  return (_values: EntryAnimationsValues) => {
    "worklet";
    return {
      initialValues: { opacity: 0, transform: [{ translateY: 4 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: REVEAL_MS, easing: OUT })),
        transform: [
          { translateY: withDelay(delay, withTiming(0, { duration: REVEAL_MS, easing: OUT })) },
        ],
      },
    };
  };
}

/** A step's detail opens: height and opacity on web, opacity alone on native. */
export const detailEnteringNative = (_values: EntryAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 0 },
    animations: { opacity: withTiming(1, { duration: 160 }) },
  };
};

/** The icon and meta of a step that just finished fade in over 150ms. */
export const finishEntering = (_values: EntryAnimationsValues) => {
  "worklet";
  return {
    initialValues: { opacity: 0.35 },
    animations: { opacity: withTiming(1, { duration: FINISH_MS }) },
  };
};

export const SEAL_MS = 260;
export const SEAL_FADE_MS = 180;
export const INOUT = Easing.bezier(0.4, 0, 0.2, 1);
const SEAL_WINDOW_MS = 300;

/**
 * The seal hand-off. The live panel records its height as it lays out and stamps the seal when it
 * unmounts. The sealed row of the same run, mounting within 300ms, takes the stamp once and
 * collapses a spacer of that height, so the panel reads as one object shrinking into its summary.
 * Nothing else depends on this: with no stamp the swap is instant.
 */
let liveBody = { runId: "", height: 0 };
let sealStamp = { runId: "", height: 0, at: 0 };

export function recordLiveBody(runId: string, height: number): void {
  liveBody = { runId, height };
}

export function stampSeal(runId: string): void {
  if (liveBody.runId !== runId) return;
  sealStamp = { runId, height: liveBody.height, at: Date.now() };
}

/** Height the panel had, once, for the sealed row of that run. 0 when there is nothing to collapse. */
export function claimSeal(runId: string): number {
  if (sealStamp.runId !== runId || Date.now() - sealStamp.at > SEAL_WINDOW_MS) return 0;
  const { height } = sealStamp;
  sealStamp = { runId: "", height: 0, at: 0 };
  return height;
}
