/**
 * Reliable binary transfer over an ordered RTCDataChannel.
 *  - bounded chunks (16 KiB) with backpressure on bufferedAmount
 *  - SHA-256 validation of the reassembled bytes
 *  - acknowledgements with retry
 *  - duplicate handling: an already-received (key, hash) is acked and ignored
 */
export const CHUNK_SIZE = 16 * 1024;
const HIGH_WATER = 1024 * 1024;
const MAX_BYTES = 40 * 1024 * 1024;

export type TransferMeta = Record<string, string | number | boolean | null>;
export type BeginMsg = { t: "xfer-begin"; id: number; key: string; size: number; hash: string; chunks: number; mime: string; meta: TransferMeta };
export type EndMsg = { t: "xfer-end"; id: number };
export type AckMsg = { t: "xfer-ack"; key: string; hash: string; ok: boolean };

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function encodeChunk(id: number, index: number, payload: Uint8Array): ArrayBuffer {
  const out = new Uint8Array(8 + payload.byteLength);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, id);
  dv.setUint32(4, index);
  out.set(payload, 8);
  return out.buffer;
}

export function decodeChunk(buf: ArrayBuffer): { id: number; index: number; payload: Uint8Array } {
  const dv = new DataView(buf);
  return { id: dv.getUint32(0), index: dv.getUint32(4), payload: new Uint8Array(buf, 8) };
}

export type Received = { key: string; hash: string; bytes: Uint8Array; mime: string; meta: TransferMeta };

/** Receiver state machine; feed it every data-channel message. */
export class TransferReceiver {
  private open = new Map<number, { begin: BeginMsg; parts: (Uint8Array | null)[]; got: number; ignore: boolean }>();
  private done = new Map<string, string>(); // key -> hash

  constructor(
    private readonly onComplete: (r: Received) => void,
    private readonly sendAck: (a: AckMsg) => void,
  ) {}

  /** Returns true if the message belonged to the transfer protocol. */
  async handle(data: string | ArrayBuffer | object): Promise<boolean> {
    if (data instanceof ArrayBuffer) {
      const { id, index, payload } = decodeChunk(data);
      const st = this.open.get(id);
      if (!st || st.ignore || index >= st.parts.length || st.parts[index]) return true;
      st.parts[index] = new Uint8Array(payload); // copy out of the shared buffer
      st.got++;
      return true;
    }
    const msg = data as { t?: string };
    if (msg.t === "xfer-begin") {
      const b = msg as BeginMsg;
      if (b.size > MAX_BYTES || b.chunks !== Math.ceil(b.size / CHUNK_SIZE) || !/^[0-9a-f]{64}$/.test(b.hash)) {
        this.sendAck({ t: "xfer-ack", key: String(b.key), hash: String(b.hash), ok: false });
        return true;
      }
      const duplicate = this.done.get(b.key) === b.hash;
      this.open.set(b.id, { begin: b, parts: new Array(b.chunks).fill(null), got: 0, ignore: duplicate });
      return true;
    }
    if (msg.t === "xfer-end") {
      const { id } = msg as EndMsg;
      const st = this.open.get(id);
      if (!st) return true;
      this.open.delete(id);
      const { begin } = st;
      if (st.ignore) {
        this.sendAck({ t: "xfer-ack", key: begin.key, hash: begin.hash, ok: true });
        return true;
      }
      if (st.got !== begin.chunks) {
        this.sendAck({ t: "xfer-ack", key: begin.key, hash: begin.hash, ok: false });
        return true;
      }
      const bytes = new Uint8Array(begin.size);
      let off = 0;
      for (const p of st.parts) { bytes.set(p!, off); off += p!.byteLength; }
      const hash = off === begin.size ? await sha256Hex(bytes) : "";
      const ok = hash === begin.hash;
      if (ok) {
        this.done.set(begin.key, hash);
        this.onComplete({ key: begin.key, hash, bytes, mime: begin.mime, meta: begin.meta });
      }
      this.sendAck({ t: "xfer-ack", key: begin.key, hash: begin.hash, ok });
      return true;
    }
    return false;
  }

  forget(key: string) { this.done.delete(key); }
}

type Channel = Pick<RTCDataChannel, "send" | "bufferedAmount" | "readyState" | "addEventListener" | "removeEventListener"> & { bufferedAmountLowThreshold: number };

/** Sender: one transfer at a time; resolves when the peer acknowledges a matching hash. */
export class TransferSender {
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private waiters = new Map<string, (ok: boolean) => void>();

  constructor(private readonly getChannel: () => Channel | null) {}

  handleAck(a: AckMsg) {
    const w = this.waiters.get(`${a.key}|${a.hash}`);
    if (w) { this.waiters.delete(`${a.key}|${a.hash}`); w(a.ok); }
  }

  send(key: string, bytes: Uint8Array, mime: string, meta: TransferMeta = {}, attempts = 3): Promise<{ hash: string }> {
    const run = async () => {
      const hash = await sha256Hex(bytes);
      let lastErr: unknown = null;
      for (let i = 0; i < attempts; i++) {
        try {
          const ok = await this.sendOnce(key, bytes, hash, mime, meta);
          if (ok) return { hash };
          lastErr = new Error("peer_rejected");
        } catch (e) { lastErr = e; }
      }
      throw lastErr ?? new Error("transfer_failed");
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async sendOnce(key: string, bytes: Uint8Array, hash: string, mime: string, meta: TransferMeta): Promise<boolean> {
    const ch = this.getChannel();
    if (!ch || ch.readyState !== "open") throw new Error("channel_closed");
    const id = this.nextId++;
    const chunks = Math.ceil(bytes.byteLength / CHUNK_SIZE);
    const ackPromise = new Promise<boolean>((resolve) => {
      this.waiters.set(`${key}|${hash}`, resolve);
      setTimeout(() => { if (this.waiters.delete(`${key}|${hash}`)) resolve(false); }, 20000);
    });
    ch.bufferedAmountLowThreshold = HIGH_WATER / 4;
    ch.send(JSON.stringify({ t: "xfer-begin", id, key, size: bytes.byteLength, hash, chunks, mime, meta } satisfies BeginMsg));
    for (let i = 0; i < chunks; i++) {
      if (ch.readyState !== "open") throw new Error("channel_closed");
      if (ch.bufferedAmount > HIGH_WATER) await waitLow(ch);
      ch.send(encodeChunk(id, i, bytes.subarray(i * CHUNK_SIZE, Math.min(bytes.byteLength, (i + 1) * CHUNK_SIZE))));
    }
    ch.send(JSON.stringify({ t: "xfer-end", id } satisfies EndMsg));
    return ackPromise;
  }
}

function waitLow(ch: Channel): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { ch.removeEventListener("bufferedamountlow", done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 2000);
    ch.addEventListener("bufferedamountlow", done);
  });
}
