"use client";
/**
 * Group WebRTC mesh (2–5 people). Every pair of members has one RTCPeerConnection
 * with a stable role: the member with the LOWER position is always the offerer.
 * Signaling travels on the private Realtime channel; every message names the
 * sender's page session and user, and directed messages name the recipient
 * session, so stale messages (old tabs, reloads) are ignored. Early ICE
 * candidates are buffered until the remote description exists.
 */
import { TransferReceiver, TransferSender, type AckMsg, type Received, type TransferMeta } from "./transfer";

export type SignalMsg =
  | { kind: "hello"; from: string; user: string; pos: number }
  | { kind: "offer"; from: string; user: string; to: string; epoch: number; sdp: RTCSessionDescriptionInit }
  | { kind: "answer"; from: string; user: string; to: string; epoch: number; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; from: string; user: string; to: string; epoch: number; candidate: RTCIceCandidateInit };

export type LinkState = { ice: RTCIceConnectionState | "new"; channelOpen: boolean };

export type MeshEvents = {
  onRemoteStream: (user: string, s: MediaStream | null) => void;
  onState: (user: string, s: LinkState) => void;
  onMessage: (user: string, msg: Record<string, unknown>) => void;
  onFile: (user: string, r: Received) => void;
  sendSignal: (msg: SignalMsg) => void;
};

/** One connection to one other member. */
class PeerLink {
  pc: RTCPeerConnection | null = null;
  dc: RTCDataChannel | null = null;
  epoch = 0;
  private pendingIce: RTCIceCandidateInit[] = [];
  private videoSender: RTCRtpSender | null = null;
  private audioSender: RTCRtpSender | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  readonly sender: TransferSender;
  private receiver: TransferReceiver;
  closed = false;

  constructor(
    readonly user: string,
    readonly remoteSession: string,
    readonly offerer: boolean,
    private readonly mesh: MeshSession,
  ) {
    this.sender = new TransferSender(() => this.dc);
    this.receiver = new TransferReceiver((r) => mesh.ev.onFile(user, r), (a) => this.sendJson(a));
  }

  get channelOpen() { return this.dc?.readyState === "open"; }
  get alive() { return !!this.pc && !["failed", "closed"].includes(this.pc.connectionState); }

  async start(iceRestart = false) {
    if (this.closed) return;
    if (!iceRestart || !this.pc) {
      this.createPc(this.epoch + 1);
      this.dc = this.pc!.createDataChannel("klikilig", { ordered: true });
      this.wireChannel(this.dc);
    }
    const offer = await this.pc!.createOffer({ iceRestart });
    await this.pc!.setLocalDescription(offer);
    this.mesh.signal({ kind: "offer", to: this.remoteSession, epoch: this.epoch, sdp: this.pc!.localDescription!.toJSON() });
  }

  async onOffer(epoch: number, sdp: RTCSessionDescriptionInit) {
    if (this.offerer) return;
    if (epoch < this.epoch) return;
    if (!this.pc || epoch > this.epoch) this.createPc(epoch);
    await this.pc!.setRemoteDescription(sdp);
    await this.flushIce();
    const answer = await this.pc!.createAnswer();
    await this.pc!.setLocalDescription(answer);
    this.mesh.signal({ kind: "answer", to: this.remoteSession, epoch, sdp: this.pc!.localDescription!.toJSON() });
  }

  async onAnswer(epoch: number, sdp: RTCSessionDescriptionInit) {
    if (!this.offerer || epoch !== this.epoch || !this.pc) return;
    if (this.pc.signalingState !== "have-local-offer") return; // duplicate answer
    await this.pc.setRemoteDescription(sdp);
    await this.flushIce();
  }

  async onIce(epoch: number, candidate: RTCIceCandidateInit) {
    if (epoch !== this.epoch || !this.pc) return;
    if (!this.pc.remoteDescription) this.pendingIce.push(candidate);
    else await this.pc.addIceCandidate(candidate).catch(() => undefined);
  }

  private async flushIce() {
    const list = this.pendingIce;
    this.pendingIce = [];
    for (const c of list) await this.pc?.addIceCandidate(c).catch(() => undefined);
  }

  private createPc(epoch: number) {
    this.pc?.close();
    this.dc = null;
    this.epoch = epoch;
    this.pendingIce = [];
    const pc = new RTCPeerConnection({ iceServers: this.mesh.iceServers, iceTransportPolicy: this.mesh.forceRelay ? "relay" : "all" });
    this.pc = pc;
    // Fixed transceivers: cameras/mics can start later via replaceTrack without renegotiation.
    if (this.offerer) {
      this.videoSender = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
      this.audioSender = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
    } else {
      this.videoSender = null;
      this.audioSender = null;
    }
    const remoteStream = new MediaStream();
    pc.ontrack = (e) => {
      if (!this.offerer) {
        const t = e.transceiver;
        t.direction = "sendrecv";
        if (e.track.kind === "video") this.videoSender = t.sender;
        else this.audioSender = t.sender;
        this.applyTracks();
      }
      remoteStream.addTrack(e.track);
      this.mesh.ev.onRemoteStream(this.user, remoteStream);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.mesh.signal({ kind: "ice", to: this.remoteSession, epoch: this.epoch, candidate: e.candidate.toJSON() });
    };
    pc.oniceconnectionstatechange = () => {
      this.emitState();
      if (pc !== this.pc || this.closed) return;
      if (pc.iceConnectionState === "failed" && this.offerer) void this.start(true);
      if (pc.iceConnectionState === "disconnected" && this.offerer) {
        if (this.restartTimer) clearTimeout(this.restartTimer);
        this.restartTimer = setTimeout(() => { if (this.pc === pc && pc.iceConnectionState === "disconnected") void this.start(true); }, 4000);
      }
      if (pc.iceConnectionState === "closed" || pc.iceConnectionState === "failed") this.mesh.ev.onRemoteStream(this.user, null);
    };
    pc.ondatachannel = (e) => { this.dc = e.channel; this.wireChannel(e.channel); };
    this.applyTracks();
    this.emitState();
  }

  private wireChannel(dc: RTCDataChannel) {
    dc.binaryType = "arraybuffer";
    dc.onopen = () => this.emitState();
    dc.onclose = () => this.emitState();
    dc.onmessage = async (e) => {
      if (e.data instanceof ArrayBuffer) { await this.receiver.handle(e.data); return; }
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(e.data as string); } catch { return; }
      if (msg.t === "xfer-ack") { this.sender.handleAck(msg as unknown as AckMsg); return; }
      if (await this.receiver.handle(msg)) return;
      this.mesh.ev.onMessage(this.user, msg);
    };
  }

  emitState() {
    this.mesh.ev.onState(this.user, { ice: this.pc?.iceConnectionState ?? "new", channelOpen: this.channelOpen });
  }

  sendJson(msg: object): boolean {
    if (this.dc?.readyState !== "open") return false;
    this.dc.send(JSON.stringify(msg));
    return true;
  }

  applyTracks() {
    const v = this.mesh.publishAllowed ? this.mesh.localVideo : null;
    const a = this.mesh.publishAllowed ? this.mesh.localAudio : null;
    void this.videoSender?.replaceTrack(v).catch(() => undefined);
    void this.audioSender?.replaceTrack(a).catch(() => undefined);
  }

  close() {
    this.closed = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.dc?.close();
    this.pc?.close();
    this.pc = null;
    this.dc = null;
    this.mesh.ev.onRemoteStream(this.user, null);
    this.mesh.ev.onState(this.user, { ice: "closed", channelOpen: false });
  }
}

export class MeshSession {
  readonly sessionId = crypto.randomUUID();
  private links = new Map<string, PeerLink>(); // by remote user id
  private members = new Map<string, number>(); // user id -> position
  localVideo: MediaStreamTrack | null = null;
  localAudio: MediaStreamTrack | null = null;
  publishAllowed = true;
  private closed = false;

  constructor(
    private readonly userId: string,
    private myPos: number,
    public iceServers: RTCIceServer[],
    readonly ev: MeshEvents,
    readonly forceRelay = false,
  ) {}

  setIceServers(s: RTCIceServer[]) { this.iceServers = s; }

  /** Authoritative membership from the database. Links to people who left are closed. */
  setMembers(list: { user_id: string; position: number }[]) {
    this.members = new Map(list.map((m) => [m.user_id, m.position]));
    const me = this.members.get(this.userId);
    if (me !== undefined) this.myPos = me;
    for (const [user, link] of this.links) {
      if (!this.members.has(user)) { link.close(); this.links.delete(user); }
    }
  }

  signal(partial: Record<string, unknown>) {
    this.ev.sendSignal({ ...partial, from: this.sessionId, user: this.userId } as SignalMsg);
  }

  /** Announce presence; lower positions respond by (re)creating their connection to us. */
  hello() { this.signal({ kind: "hello", pos: this.myPos }); }

  async handleSignal(msg: SignalMsg) {
    if (this.closed || msg.from === this.sessionId || msg.user === this.userId) return;
    if (!this.members.has(msg.user)) return; // only current members of this room
    const theirPos = this.members.get(msg.user)!;
    const offerer = this.myPos < theirPos;
    let link = this.links.get(msg.user);
    if (link && link.remoteSession !== msg.from && (msg.kind === "hello" || msg.kind === "offer")) {
      // They reloaded or opened a new tab: replace the old connection.
      link.close(); this.links.delete(msg.user); link = undefined;
    }
    if (msg.kind === "hello") {
      if (offerer) {
        if (!link || !link.alive) {
          link?.close();
          link = new PeerLink(msg.user, msg.from, true, this);
          this.links.set(msg.user, link);
          await link.start();
        }
      } else if (!link || !link.alive) {
        this.hello(); // let the offerer know we're here
      }
      return;
    }
    if (msg.to !== this.sessionId) return;
    if (msg.kind === "offer") {
      if (offerer) return;
      if (!link) { link = new PeerLink(msg.user, msg.from, false, this); this.links.set(msg.user, link); }
      await link.onOffer(msg.epoch, msg.sdp);
    } else if (msg.kind === "answer") {
      if (link?.remoteSession === msg.from) await link.onAnswer(msg.epoch, msg.sdp);
    } else if (msg.kind === "ice") {
      if (link?.remoteSession === msg.from) await link.onIce(msg.epoch, msg.candidate);
    }
  }

  isOpen(user: string) { return this.links.get(user)?.channelOpen ?? false; }
  openUsers() { return [...this.links.values()].filter((l) => l.channelOpen).map((l) => l.user); }

  /** Send to every open connection; returns how many received it. */
  sendJson(msg: object): number {
    let n = 0;
    for (const l of this.links.values()) if (l.sendJson(msg)) n++;
    return n;
  }
  sendJsonTo(user: string, msg: object): boolean { return this.links.get(user)?.sendJson(msg) ?? false; }

  /** Reliable file transfer to one member. */
  sendFileTo(user: string, key: string, bytes: Uint8Array, mime: string, meta: TransferMeta = {}) {
    const l = this.links.get(user);
    if (!l) return Promise.reject(new Error("channel_closed"));
    return l.sender.send(key, bytes, mime, meta);
  }

  setLocalTracks(video: MediaStreamTrack | null, audio: MediaStreamTrack | null) {
    this.localVideo = video;
    this.localAudio = audio;
    for (const l of this.links.values()) l.applyTracks();
  }

  /** Adult private: tracks are published only while consent allows. */
  setPublishAllowed(allowed: boolean) {
    this.publishAllowed = allowed;
    for (const l of this.links.values()) l.applyTracks();
  }

  close() {
    this.closed = true;
    for (const l of this.links.values()) l.close();
    this.links.clear();
  }
}
