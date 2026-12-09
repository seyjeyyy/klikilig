import { describe, expect, it } from "vitest";
import { CHUNK_SIZE, encodeChunk, sha256Hex, TransferReceiver, TransferSender, type AckMsg, type Received } from "@/lib/booth/transfer";
import { clampGraphemes, countGraphemes, NOTE_LIMIT } from "@/lib/graphemes";

describe("graphemes", () => {
  it("counts user-perceived characters (emoji, Filipino, line breaks)", () => {
    expect(countGraphemes("mahal kita ❤️")).toBe(12);
    expect(countGraphemes("👩‍❤️‍👨")).toBe(1);
    expect(countGraphemes("ñ\nñ")).toBe(3);
    expect(countGraphemes("a\r\nb")).toBe(3);
  });
  it("clamps to 160 without splitting emoji", () => {
    const s = "😘".repeat(200);
    const c = clampGraphemes(s, NOTE_LIMIT);
    expect(countGraphemes(c)).toBe(160);
    expect(c).toBe("😘".repeat(160));
  });
});

/** In-memory fake data channel pair. */
function linkedChannels(opts: { dropChunkIndex?: number } = {}) {
  type Ch = { readyState: "open"; bufferedAmount: number; bufferedAmountLowThreshold: number; send: (d: string | ArrayBuffer | ArrayBufferView) => void; addEventListener: () => void; removeEventListener: () => void; peer?: (d: string | ArrayBuffer) => void };
  const mk = (): Ch => ({ readyState: "open", bufferedAmount: 0, bufferedAmountLowThreshold: 0, send: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  const a = mk(), b = mk();
  let chunkCount = 0;
  const wire = (from: Ch, to: () => ((d: string | ArrayBuffer) => void) | undefined, dropping: boolean) => {
    from.send = (d) => {
      const buf = typeof d === "string" ? d : d instanceof ArrayBuffer ? d.slice(0) : (d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer);
      if (dropping && typeof buf !== "string" && opts.dropChunkIndex !== undefined && chunkCount++ === opts.dropChunkIndex) return;
      queueMicrotask(() => to()?.(buf));
    };
  };
  wire(a, () => b.peer, true);
  wire(b, () => a.peer, false);
  return { a, b };
}

function setup(opts: { dropChunkIndex?: number } = {}) {
  const { a, b } = linkedChannels(opts);
  const got: Received[] = [];
  const sender = new TransferSender(() => a as unknown as RTCDataChannel);
  const receiver = new TransferReceiver((r) => got.push(r), (ack: AckMsg) => b.send(JSON.stringify(ack)));
  b.peer = (d) => { void receiver.handle(typeof d === "string" ? JSON.parse(d) : d); };
  a.peer = (d) => { if (typeof d === "string") { const m = JSON.parse(d); if (m.t === "xfer-ack") sender.handleAck(m); } };
  return { sender, got };
}

describe("transfer protocol", () => {
  const bytes = new Uint8Array(CHUNK_SIZE * 3 + 123).map((_, i) => (i * 31) % 256);

  it("delivers bytes in bounded chunks with a matching SHA-256", async () => {
    const { sender, got } = setup();
    const { hash } = await sender.send("frame:r1:host", bytes, "image/jpeg", { seat: "host" });
    expect(got).toHaveLength(1);
    expect(got[0].hash).toBe(hash);
    expect(hash).toBe(await sha256Hex(bytes));
    expect(Array.from(got[0].bytes)).toEqual(Array.from(bytes));
    expect(encodeChunk(1, 0, bytes.subarray(0, CHUNK_SIZE)).byteLength).toBe(CHUNK_SIZE + 8);
  });

  it("acks duplicates without delivering them twice", async () => {
    const { sender, got } = setup();
    await sender.send("frame:r1:guest", bytes, "image/jpeg");
    await sender.send("frame:r1:guest", bytes, "image/jpeg");
    expect(got).toHaveLength(1);
  });

  it("an interrupted transfer is rejected, then retried successfully (never a partial frame)", async () => {
    const { sender, got } = setup({ dropChunkIndex: 1 });
    await sender.send("frame:r2:host", bytes, "image/jpeg");
    expect(got).toHaveLength(1);
    expect(Array.from(got[0].bytes)).toEqual(Array.from(bytes));
  });
});
