/* global AudioWorkletProcessor, registerProcessor */

// Runs on the audio thread. Collects microphone samples into 2048-sample
// frames and posts each frame to the main thread.
const FRAME_SIZE = 2048;

class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(FRAME_SIZE);
    this.length = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.frame[this.length++] = channel[i];
        if (this.length === FRAME_SIZE) {
          this.port.postMessage(this.frame.slice(0));
          this.length = 0;
        }
      }
    }
    return true; // keep running until the node is disconnected
  }
}

registerProcessor("mic-processor", MicProcessor);
