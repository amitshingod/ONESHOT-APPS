import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";

// Mock Web Audio API primitives for jsdom environment
class FakeAudioParam {
  value = 0;
  setTargetAtTime(v: number) {
    this.value = v;
  }
  setValueAtTime(v: number) {
    this.value = v;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
}

class FakeAudioNode {
  connect() {
    return this;
  }
  disconnect() {}
}

class FakeAudioContext {
  state = "running";
  sampleRate = 44100;
  currentTime = 0;
  destination = new FakeAudioNode();

  resume = async () => {};
  createGain() {
    return Object.assign(new FakeAudioNode(), { gain: new FakeAudioParam() });
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeAudioNode(), {
      threshold: new FakeAudioParam(),
      knee: new FakeAudioParam(),
      ratio: new FakeAudioParam(),
      attack: new FakeAudioParam(),
      release: new FakeAudioParam(),
    });
  }
  createChannelSplitter() {
    return new FakeAudioNode();
  }
  createChannelMerger() {
    return new FakeAudioNode();
  }
  createAnalyser() {
    return Object.assign(new FakeAudioNode(), {
      fftSize: 256,
      getFloatTimeDomainData: () => {},
    });
  }
  createStereoPanner() {
    return Object.assign(new FakeAudioNode(), { pan: new FakeAudioParam() });
  }
  createConvolver() {
    return Object.assign(new FakeAudioNode(), { buffer: null });
  }
  createDelay() {
    return Object.assign(new FakeAudioNode(), { delayTime: new FakeAudioParam() });
  }
  createBiquadFilter() {
    return Object.assign(new FakeAudioNode(), {
      type: "lowshelf",
      frequency: new FakeAudioParam(),
      Q: new FakeAudioParam(),
      gain: new FakeAudioParam(),
    });
  }
  createBuffer(_ch: number, len: number, sr: number) {
    return {
      sampleRate: sr,
      length: len,
      duration: len / sr,
      numberOfChannels: _ch,
      getChannelData: () => new Float32Array(len),
    };
  }
}

Object.defineProperty(window, "AudioContext", {
  writable: true,
  value: FakeAudioContext,
});

// Canvas mock for jsdom
HTMLCanvasElement.prototype.getContext = (() => ({
  scale: () => {},
  clearRect: () => {},
  fillRect: () => {},
  beginPath: () => {},
  moveTo: () => {},
  lineTo: () => {},
  stroke: () => {},
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;
