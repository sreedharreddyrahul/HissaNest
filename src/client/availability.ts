export class RequestFailure extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
type Saved = { revision: number };
type Snapshot = Saved & { days: string; locked: boolean };
const uncertain =
  "Couldn’t confirm the save. Your dates are still selected. Try Save availability again.";
export async function saveAvailability(
  desired: string,
  revision: number,
  write: () => Promise<Saved>,
  read: () => Promise<Snapshot>,
): Promise<Saved> {
  // Retry once, only with the original revision. Never overwrite a concurrent edit.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await write();
    } catch (error) {
      if (!(error instanceof RequestFailure)) throw error;
      if (error.status !== 409 && error.status < 500) throw error;
      let current: Snapshot;
      try {
        current = await read();
      } catch (e) {
        if (e instanceof RequestFailure && e.status < 500) throw e;
        throw Error(uncertain);
      }
      if (current.days === desired) return { revision: current.revision };
      if (current.locked)
        throw Error("This month is finalized. No dates were changed.");
      if (current.revision !== revision || error.status === 409)
        throw Error(
          "The calendar changed in another session. Review your selected dates before reloading.",
        );
    }
  }
  throw Error(uncertain);
}
