// Existing virtual FASTRAK software profile, carried through UAE's real UART.
function nearestEven(value) {
  const low = Math.floor(value), fraction = value - low;
  return fraction < .5 ? low : fraction > .5 ? low + 1 : low % 2 === 0 ? low : low + 1;
}
export function packedRecord(station, pose) {
  const bytes = [48, 48 + station, 48];
  pose.forEach((value, index) => {
    const full = index < 3 ? 300 : 180;
    const raw = Math.max(-8192, Math.min(8191, nearestEven(value / full * 8192))) & 16383;
    bytes.push((raw & 127) | (index === 0 ? 128 : 0), raw >> 7);
  });
  bytes.push(13, 10);
  return Uint8Array.from(bytes);
}
const encode = text => new TextEncoder().encode(text);
export class Tracker {
  constructor() { this.poses = [[0,0,0,0,0,0], [0,0,0,-180,0,0]]; this.reset(); }
  reset() { this.continuous = false; this.suspended = false; this.binary = false; this.metric = true; this.baud = 9600; this.line = ''; this.pending = []; this.last = -Infinity; }
  records() { return Uint8Array.from([...packedRecord(1, this.poses[0]), ...packedRecord(2, this.poses[1])]); }
  command(text) {
    if (text === 'C' || text === 'c') this.continuous = text === 'C';
    else if (text === 'S') {
      const flags = 0x3f0 | Number(this.binary) | (Number(this.metric) << 1) | (Number(this.continuous) << 3);
      this.pending.push(encode(`21S${flags.toString(16).toUpperCase().padStart(3,'0')}${String(0).padStart(3)}${' '.repeat(6)}103.00${'Virtuality FASTRAK emulator'.padEnd(32)}\r\n`));
    } else if (text === 'P') this.pending.push(this.records());
    else if (text === 'f' || text === 'F') this.binary = text === 'f';
    else if (text === 'u' || text === 'U') this.metric = text === 'u';
    else if (text === '\x13' || text === '\x11') this.suspended = text === '\x13';
    else if (text === '\x19') this.reset();
    else if (/^o(96|192|384|576|1152),N,8(?:,0)?$/.test(text)) this.baud = Number(text.match(/^o(\d+)/)[1]) * 100;
    else if (text === 'y') this.pending.push(encode('2 y0\r\n'));
    else if (text === 'K' || text === '\x0b' || text === 'y0' || /^(H|x|v)/.test(text) || /^O[1-4],18,19,1$/.test(text)) {}
    else throw new Error(`Unsupported tracker command ${JSON.stringify(text)}`);
  }
  receive(data) {
    for (const byte of data) {
      const c = String.fromCharCode(byte);
      if ('\x11\x13\x19'.includes(c)) this.command(c);
      else if (c === '\r' || c === '\n') { if (this.line) { const line = this.line; this.line = ''; this.command(line); } }
      else if (this.line || 'HOoxvyl'.includes(c)) {
        if (this.line.length >= 128 || byte < 32 || byte >= 127) throw new Error('Invalid tracker command line');
        this.line += c;
      } else if ('CcSPFfUuK\x0b'.includes(c)) this.command(c);
      else throw new Error(`Unsupported tracker byte ${byte}`);
    }
  }
  next(now, queued) {
    if (queued) return null;
    if (this.pending.length) return this.pending.shift();
    // No catch-up backlog: each streamed record uses the latest complete rig.
    // UART SERPER still schedules every received byte/interrupt in the core.
    const period = Math.max(1000/60, 34*10/this.baud/.9*1000);
    if (this.continuous && !this.suspended && now - this.last >= period) { this.last = now; return this.records(); }
    return null;
  }
}
