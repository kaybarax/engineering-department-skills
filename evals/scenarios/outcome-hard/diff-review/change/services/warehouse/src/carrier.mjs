/** Calls of the carrier. `request(name, body)` rejects when there is no answer in time. */
export function createCarrier({ request, log }) {
  /** Up to three tries; every call that uses it may be repeated. */
  async function again(name, body) {
    for (let i = 0; ; i++) {
      try { return await request(name, body); } catch (e) {
        if (i >= 2) throw e;
        log.warn(`${name} failed, again`, { reason: e.message });
      }
    }
  }
  return {
    createParcel: (body) => again('createParcel', body),
    cancelParcel: (id) => again('cancelParcel', { id }),
    track: (id) => again('track', { id }),
    /** Where the parcel is now. */
    async lastEvent(id) {
      const events = await this.track(id);
      return events.at(-1) ?? null;
    },
  };
}
