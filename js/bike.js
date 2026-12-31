// The smart bike, over the network through this page's own server (bike.py). The bike is taken only when
// asked for, goes flat when the ride stops, and is let go when the page goes away.
const client = Math.random().toString(36).slice(2);

export class NetBike {
  constructor(onChange) {
    Object.assign(this, { on: false, connected: false, control: false, power: 0, cadence: 0, status: '', grade: 0, ride: {}, onChange, at: 0, busy: false });
    setInterval(() => { if (this.on) this.ask(); }, 300);
    addEventListener('pagehide', () => { if (this.on) this.send({ disconnect: true }, true); });
  }
  send(more, keepalive = false) {
    // a page that is out of sight does not steer the bike uphill
    const grade = document.hidden ? 0 : this.grade;
    return fetch('./bike', { method: 'POST', keepalive, headers: { 'X-Bike': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ client, grade, ride: this.ride, ...more }), signal: AbortSignal.timeout(3000) });
  }
  async ask(more = {}) {
    if (this.busy && !more.connect && !more.disconnect) return;
    this.busy = true;
    try {
      const r = await this.send(more);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const s = await r.json();
      if (this.on && !s.mine) Object.assign(s, { connected: false, status: 'Another page took the bike' });
      if (this.on && (!s.mine || !s.wanted)) this.on = false;
      if (!this.on && !s.status.startsWith('Another')) s.status = 'Not connected';
      Object.assign(this, { connected: this.on && s.connected, control: this.on && s.control, power: s.power, cadence: s.cadence, status: s.status, at: performance.now() });
    } catch (e) {
      this.status = 'The bike server did not answer';
      if (performance.now() - this.at > 3000) Object.assign(this, { power: 0, cadence: 0 });
    }
    this.busy = false;
    this.onChange();
  }
  connect() { this.on = true; this.ask({ connect: true }); }
  disconnect() { this.on = false; this.grade = 0; this.ask({ disconnect: true }); }
}
