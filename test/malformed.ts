// What a browser may send whatever the types say, for the tests that it is
// refused.

/** `value` where the types ask for something else. */
export const buildMalformed = (value: unknown) => value as never;
