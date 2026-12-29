// A field an edit form leaves as it is stored. The draft itself marks it, so
// what a save changes can be read from the draft alone.

/** The stored value stays; `kept` is what the form shows of it. */
export type Kept<T> = { kept: T };

/** Whether a field's `value` is kept as stored, rather than given. */
export const isKept = <Given, Shown>(value: Given | Kept<Shown>): value is Kept<Shown> =>
  typeof value === "object" && value !== null && "kept" in value;

/** A form field's rule: what `check` says, or nothing when the field is kept. */
export const createKeptRule =
  <Given, Shown>(check: (input: { value: Given }) => string | undefined) =>
  ({ value }: { value: Given | Kept<Shown> }): string | undefined =>
    isKept(value) ? undefined : check({ value });
