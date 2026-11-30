/** In-memory queue with the interface of the real one: at-least-once delivery, dead letters after 3 tries. */
export function createQueue() {
  const waiting = [];
  const dead = [];
  return {
    waiting, dead,
    send(type, body) { waiting.push({ type, body: JSON.parse(JSON.stringify(body)), tries: 0 }); },
    async drain(handler) {
      while (waiting.length) {
        const m = waiting.shift();
        try { await handler(m); } catch (e) {
          m.tries++;
          m.reason = e.message;
          (m.tries >= 3 ? dead : waiting).push(m);
        }
      }
    },
  };
}
