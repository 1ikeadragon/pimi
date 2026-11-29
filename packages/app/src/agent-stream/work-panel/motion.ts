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
