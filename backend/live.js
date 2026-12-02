// Invalidation events carry no order details. Clients fetch data through the normal API.
export function createLiveUpdates() {
  const channels = { menu: new Set(), operations: new Set() };

  function subscribe(channel) {
    const listeners = channels[channel];
    return (req, res) => {
      if (listeners.size >= 150) return res.status(503).json({ error: 'Live updates are busy.' });
      res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      res.write(': connected\n\n');
      listeners.add(res);
      const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 20_000);
      const reconnect = setTimeout(() => res.end(), 5 * 60_000);
      res.on('close', () => {
        listeners.delete(res);
        clearInterval(heartbeat);
        clearTimeout(reconnect);
      });
    };
  }

  function publish(channel) {
    for (const res of channels[channel]) res.write('data: {}\n\n');
  }

  function close() {
    for (const listeners of Object.values(channels)) {
      for (const res of listeners) res.end();
    }
  }

  return { subscribe, publish, close };
}
