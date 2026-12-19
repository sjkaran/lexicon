// events.js — a ~10 line publish/subscribe bus.
// The dictionary service emits "change"; the sky, the list and the counter each
// subscribe. The service never knows who is listening (that is the whole point).

export function createEmitter() {
  const handlers = new Map();               // event name -> Set of functions
  return {
    /** Subscribe. Returns an unsubscribe function. */
    on(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
      return () => handlers.get(type)?.delete(fn);
    },
    /** Notify subscribers. One failing subscriber never breaks the others. */
    emit(type, detail) {
      for (const fn of [...(handlers.get(type) ?? [])]) {
        try { fn(detail); } catch (err) { console.error(`[events] "${type}" handler threw`, err); }
      }
    },
  };
}
