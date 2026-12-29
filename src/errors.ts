/** The token is no longer accepted, or the session ran out. */
export class SignedOut extends Error {}

export class HttpError extends Error {
  constructor(what: string, readonly status: number) {
    super(`${what} failed: ${status}`);
  }
}

/** A hung request must not keep the session busy forever. */
export const timeout = () => AbortSignal.timeout(30_000);
