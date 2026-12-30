/** A problem to show to the owner in plain words. Anything else is logged and answered with a general message. */
export class UserError extends Error {}

/** Stops with a message for the owner. Usable inside expressions: `x || bad('…')`. */
export const bad = message => {
  throw new UserError(message);
};
