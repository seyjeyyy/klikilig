"use client";
/**
 * WebRTC connection with stable roles: the host is always the offerer, the guest
 * always answers. Signaling messages travel on the private Realtime channel and
 * are addressed by per-page session ids so stale messages are ignored. Early ICE
 * candidates are buffered until the remote description exists.
 */
import { TransferReceiver, TransferSender, type AckMsg, type Received } from "./transfer";

export type Seat = "host" | "guest";
export type SignalMsg =
  | { kind: "hello"; from: string }
  | { kind: "offer"; from: string; to: string; epoch: number; sdp: RTCSessionDescriptionInit }
  | { kind: "answer"; from: string; to: string; epoch: number; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; from: string; to: string; epoch: number; candidate: RTCIceCandidateInit };

export type PeerEvents = {
  onRemoteStream: (s: MediaStream | null) => void;
  onState: (s: { ice: RTCIceConnectionState | "new"; channelOpen: boolean }) => void;
  onMessage: (msg: Record<string, unknown>) => void;
  onFile: (r: Received) => void;
  sendSignal: (msg: SignalMsg) => void;
};

export class PeerSession {
  readonly sessionId = crypto.randomUUID();
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private remoteSession: string | null = null;
  private epoch = 0;
  private pendingIce: RTCIceCandidateInit[] = [];
  private videoSender: RTCRtpSender | null = null;
  private audioSender: RTCRtpSender | null = null;
  private localVideo: MediaStreamTrack | null = null;
  private localAudio: MediaStreamTrack | null = null;
  private publishAllowed = true;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  readonly sender: TransferSender;
  private receiver: TransferReceiver;
  private closed = false;

  constructor(private readonly seat: Seat, private iceServers: RTCIceServer[], private readonly ev: PeerEvents, private readonly forceRelay = false) {
    this.sender = new TransferSender(() => this.dc);
    this.receiver = new TransferReceiver((r) => this.ev.onFile(r), (a) => this.sendJson(a));
  }

  setIceServers(s: RTCIceServer[]) { this.iceServers = s; }

  /** Announce presence; the host responds by (re)creating the connection. */
  hello() { this.ev.sendSignal({ kind: "hello", from: this.sessionId }); }

  get channelOpen() { return this.dc?.readyState === "open"; }

  async handleSignal(msg: SignalMsg) {
    if (this.closed || msg.from === this.sessionId) return;
    if (msg.kind === "hello") {
      if (this.seat === "host") {
        const alive = this.pc && this.remoteSession === msg.from && !["failed", "closed"].includes(this.pc.connectionState);
        if (!alive) await this.startAsHost(msg.from);
      }
      else if (!this.pc || this.pc.connectionState === "failed" || this.pc.connectionState === "closed" || this.remoteSession !== msg.from) this.hello();
      return;
    }
    if (msg.to !== this.sessionId) return; // stale or for another tab
    if (msg.kind === "offer" && this.seat === "guest") {
      if (msg.epoch < this.epoch && msg.from === this.remoteSession) return;
      if (msg.from !== this.remoteSession || !this.pc || msg.epoch > this.epoch) this.createPc(msg.from, msg.epoch);
      this.epoch = msg.epoch;
      await this.pc!.setRemoteDescription(msg.sdp);
      await this.flushIce();
      const answer = await this.pc!.createAnswer();
      await this.pc!.setLocalDescription(answer);
      this.ev.sendSignal({ kind: "answer", from: this.sessionId, to: msg.from, epoch: msg.epoch, sdp: this.pc!.localDescription!.toJSON() });
    } else if (msg.kind === "answer" && this.seat === "host") {
      if (msg.epoch !== this.epoch || msg.from !== this.remoteSession || !this.pc) return;
      if (this.pc.signalingState !== "have-local-offer") return; // duplicate answer
      await this.pc.setRemoteDescription(msg.sdp);
      await this.flushIce();
    } else if (msg.kind === "ice") {
      if (msg.from !== this.remoteSession || msg.epoch !== this.epoch || !this.pc) return;
      if (!this.pc.remoteDescription) this.pendingIce.push(msg.candidate);
      else await this.pc.addIceCandidate(msg.candidate).catch(() => undefined);
    }
  }

  private async flushIce() {
    const list = this.pendingIce;
    this.pendingIce = [];
    for (const c of list) await this.pc?.addIceCandidate(c).catch(() => undefined);
  }

  private async startAsHost(remote: string, iceRestart = false) {
    if (!iceRestart || !this.pc || this.remoteSession !== remote) {
      this.createPc(remote, this.epoch + 1);
      this.dc = this.pc!.createDataChannel("klikilig", { ordered: true });
      this.wireChannel(this.dc);
    }
    const offer = await this.pc!.createOffer({ iceRestart });
    await this.pc!.setLocalDescription(offer);
    this.ev.sendSignal({ kind: "offer", from: this.sessionId, to: remote, epoch: this.epoch, sdp: this.pc!.localDescription!.toJSON() });
  }

  private createPc(remote: string, epoch: number) {
    this.pc?.close();
    this.dc = null;
    this.remoteSession = remote;
    this.epoch = epoch;
    this.pendingIce = [];
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, iceTransportPolicy: this.forceRelay ? "relay" : "all" });
    this.pc = pc;
    // Fixed transceivers: camera/mic can start later via replaceTrack without renegotiation.
    if (this.seat === "host") {
      this.videoSender = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
      this.audioSender = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
    } else {
      this.videoSender = null;
      this.audioSender = null;
    }
    const remoteStream = new MediaStream();
    pc.ontrack = (e) => {
      if (this.seat === "guest") {
        // Guest: attach our tracks to the transceivers the host created.
        const t = e.transceiver;
        t.direction = "sendrecv";
        if (e.track.kind === "video") this.videoSender = t.sender;
        else this.audioSender = t.sender;
        this.applyTracks();
      }
      remoteStream.addTrack(e.track);
      this.ev.onRemoteStream(remoteStream);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.ev.sendSignal({ kind: "ice", from: this.sessionId, to: remote, epoch: this.epoch, candidate: e.candidate.toJSON() });
    };
    pc.oniceconnectionstatechange = () => {
      this.emitState();
      if (pc !== this.pc) return;
      if (pc.iceConnectionState === "failed" && this.seat === "host") void this.startAsHost(remote, true);
      if (pc.iceConnectionState === "disconnected" && this.seat === "host") {
        if (this.restartTimer) clearTimeout(this.restartTimer);
        this.restartTimer = setTimeout(() => { if (this.pc === pc && pc.iceConnectionState === "disconnected") void this.startAsHost(remote, true); }, 4000);
      }
      if (pc.iceConnectionState === "closed" || pc.iceConnectionState === "failed") this.ev.onRemoteStream(null);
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
      this.ev.onMessage(msg);
    };
  }

  private emitState() {
    this.ev.onState({ ice: this.pc?.iceConnectionState ?? "new", channelOpen: this.channelOpen });
  }

  sendJson(msg: object): boolean {
    if (this.dc?.readyState !== "open") return false;
    this.dc.send(JSON.stringify(msg));
    return true;
  }

  /** Set local tracks. Only the local user controls their own camera and mic. */
  setLocalTracks(video: MediaStreamTrack | null, audio: MediaStreamTrack | null) {
    this.localVideo = video;
    this.localAudio = audio;
    this.applyTracks();
  }

  /** Adult private: tracks are published only while consent allows. */
  setPublishAllowed(allowed: boolean) {
    this.publishAllowed = allowed;
    this.applyTracks();
  }

  private applyTracks() {
    const v = this.publishAllowed ? this.localVideo : null;
    const a = this.publishAllowed ? this.localAudio : null;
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
  }
}
