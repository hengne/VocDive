class PCM extends AudioWorkletProcessor {
  constructor() {
    super();
    // Send 20 ms blocks at the AudioContext's native rate for this provider.
    this.chunk = new Int16Array(sampleRate / 50);
    this.offset = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    const count = channel?.length ?? 128;
    for (let i = 0; i < count; i++) {
      const sample = channel?.[i] ?? 0;
      this.chunk[this.offset++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.offset === this.chunk.length) {
        this.port.postMessage(this.chunk.buffer);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm", PCM);
