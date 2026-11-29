import { Easing, withTiming, type ExitAnimationsValues } from "react-native-reanimated";

/** Spec curves: `out` for things arriving, linear for opacity. */
export const OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const STEP_MS = 220;
export const PEEK_MS = 200;
export const AGE_MS = 200;

/** Opacity of a live step by its place from the newest: the newest, one before, two before. */
export const AGE_OPACITY = [1, 0.72, 0.46] as const;

// These run on the UI thread as worklets: nothing here touches React state.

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

export const SEAL_MS = 260;
export const SEAL_FADE_MS = 180;
export const INOUT = Easing.bezier(0.4, 0, 0.2, 1);

/**
 * The seal hand-off. The live panel records its height as it lays out and says whether it is
 * mounted. The sealed row of the same run renders in the same commit that unmounts the panel, so
 * it still sees the panel mounted: it takes the height once and collapses a spacer of that
 * height, so the panel reads as one object shrinking into its summary. A row that mounts any
 * other time (scrolling, reopening the chat) finds no mounted panel and renders as is.
 */
let liveBody = { runId: "", height: 0, mounted: false };

export function recordLiveBody(runId: string, height: number): void {
  liveBody = { ...liveBody, runId, height };
}

export function setLiveMounted(runId: string, mounted: boolean): void {
  if (liveBody.runId !== runId) liveBody = { runId, height: 0, mounted };
  else liveBody = { ...liveBody, mounted };
}

/** Height the panel had, once, for the sealed row of that run. 0 when there is nothing to collapse. */
export function claimSeal(runId: string): number {
  if (liveBody.runId !== runId || !liveBody.mounted) return 0;
  const { height } = liveBody;
  liveBody = { runId: "", height: 0, mounted: false };
  return height;
}
