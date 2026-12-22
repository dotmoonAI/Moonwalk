// Hands raw microphone samples to the page, a fiftieth of a second at a time.
registerProcessor('mic', class extends AudioWorkletProcessor {
  batch = new Float32Array(1024);
  at = 0;
  process([input]) {
    if (input[0]) {
      this.batch.set(input[0], this.at);
      this.at += input[0].length;
      if (this.at >= this.batch.length) { this.port.postMessage(this.batch.slice()); this.at = 0; }
    }
    return true;
  }
});
