// Hands raw microphone samples to the page.
registerProcessor('mic', class extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
});
