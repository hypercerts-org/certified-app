// Server-side error logging that never prints an error's cause or stack:
// atproto errors attach the upstream request there, including DPoP proofs and
// access tokens. Messages are kept, with anything shaped like a JWT removed.
import "server-only";

export function logError(prefix: string, err: unknown, extra?: Record<string, unknown>) {
  const { name, message } = err instanceof Error ? err : { name: typeof err, message: String(err) };
  console.error(prefix, {
    name,
    // A message can quote a remote server at length. The pattern takes the
    // whole run after "eyJ" whether or not a JWT's other two parts follow, so
    // a message that repeats "eyJ" is read once, not once for every "eyJ".
    message: message.replace(/eyJ[\w-]+(\.[\w-]+\.[\w-]+)?/g, (run, rest?: string) =>
      rest ? "<jwt>" : run,
    ),
    ...extra,
  });
}
