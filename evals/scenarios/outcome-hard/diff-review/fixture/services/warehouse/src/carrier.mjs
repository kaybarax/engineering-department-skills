/** Calls of the carrier. `request(name, body)` rejects when there is no answer in time. */
export function createCarrier({ request, log }) {
  return {
    createParcel: (body) => request('createParcel', body),
    async cancelParcel(id) {
      for (let i = 0; ; i++) {
        try { return await request('cancelParcel', { id }); } catch (e) {
          if (i >= 2) throw e;
          log.warn('cancelParcel failed, again', { id, reason: e.message });
        }
      }
    },
    track: (id) => request('track', { id }),
  };
}
