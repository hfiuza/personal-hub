// The parts of the app that pages use, handed over once at the start.

export let app;

/** Gives the pages what they need from the app around them. */
export const init = ctx => {
  app = ctx;
};
