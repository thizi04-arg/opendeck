/**
 * Procesador AudioWorklet de tiempo real para Key Lock (Master Tempo) y Key Shift.
 * Usa doble cabezal granular con tabla Hann precalculada (sin Math.cos ni modulo por muestra)
 * para mantener carga mínima de CPU en el hilo de audio.
 */
class DeckMixPitchShifterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'pitchRatio',
        defaultValue: 1,
        minValue: 0.5,
        maxValue: 2.0,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.bufferSize = 16384;
    this.bufferMask = this.bufferSize - 1;
    this.windowSize = 2048;
    this.windowMask = this.windowSize - 1;
    this.hannTable = new Float32Array(this.windowSize);
    const twoPiOverN = (2.0 * Math.PI) / this.windowSize;
    for (let i = 0; i < this.windowSize; i++) {
      this.hannTable[i] = 0.5 * (1.0 - Math.cos(twoPiOverN * i));
    }
    this.channels = [
      new Float32Array(this.bufferSize),
      new Float32Array(this.bufferSize),
    ];
    this.writeIndex = 0;
    this.phase = 0;
    this.hasSignal = false;
    this.disposed = false;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'dispose') {
        this.disposed = true;
      }
    };
  }

  process(inputs, outputs, parameters) {
    if (this.disposed) return false;

    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1];
    const frameCount = outL.length;

    if (!input || input.length === 0 || !input[0]) {
      if (this.hasSignal) {
        this.channels[0].fill(0);
        this.channels[1].fill(0);
        this.writeIndex = 0;
        this.phase = 0;
        this.hasSignal = false;
      }
      outL.fill(0);
      if (outR) outR.fill(0);
      return true;
    }

    this.hasSignal = true;
    const inL = input[0];
    const inR = input[1] || inL;
    const ratio = parameters.pitchRatio[0];
    const ringL = this.channels[0];
    const ringR = this.channels[1];
    const bufSize = this.bufferSize;
    const mask = this.bufferMask;
    const winSize = this.windowSize;
    const winMask = this.windowMask;
    const hann = this.hannTable;
    let writeIdx = this.writeIndex;

    // Bypass rápido por bloque cuando pitchRatio ~ 1.0
    if (ratio > 0.998 && ratio < 1.002) {
      for (let i = 0; i < frameCount; i++) {
        const l = inL[i];
        const r = inR[i];
        ringL[writeIdx] = l;
        ringR[writeIdx] = r;
        outL[i] = l;
        if (outR) outR[i] = r;
        writeIdx = (writeIdx + 1) & mask;
      }
      this.writeIndex = writeIdx;
      return true;
    }

    const phaseStep = (1.0 - ratio) / winSize;
    const baseDelay = winSize * 0.25;
    let phase = this.phase;

    for (let i = 0; i < frameCount; i++) {
      ringL[writeIdx] = inL[i];
      ringR[writeIdx] = inR[i];

      const phase0 = phase;
      const phase1 = phase0 >= 0.5 ? phase0 - 0.5 : phase0 + 0.5;

      const w0 = hann[(phase0 * winSize) & winMask];
      const w1 = 1.0 - w0;

      const pos0 = writeIdx - baseDelay - phase0 * winSize;
      const pos1 = writeIdx - baseDelay - phase1 * winSize;

      const f0 = pos0 < 0 ? pos0 + bufSize : pos0;
      const i0 = f0 | 0;
      const frac0 = f0 - i0;
      const a0 = i0 & mask;
      const b0 = (a0 + 1) & mask;

      const f1 = pos1 < 0 ? pos1 + bufSize : pos1;
      const i1 = f1 | 0;
      const frac1 = f1 - i1;
      const a1 = i1 & mask;
      const b1 = (a1 + 1) & mask;

      const l0 = ringL[a0] + (ringL[b0] - ringL[a0]) * frac0;
      const l1 = ringL[a1] + (ringL[b1] - ringL[a1]) * frac1;
      outL[i] = l0 * w0 + l1 * w1;

      if (outR) {
        const r0 = ringR[a0] + (ringR[b0] - ringR[a0]) * frac0;
        const r1 = ringR[a1] + (ringR[b1] - ringR[a1]) * frac1;
        outR[i] = r0 * w0 + r1 * w1;
      }

      phase += phaseStep;
      if (phase >= 1.0) phase -= 1.0;
      else if (phase < 0.0) phase += 1.0;

      writeIdx = (writeIdx + 1) & mask;
    }

    this.writeIndex = writeIdx;
    this.phase = phase;
    return true;
  }
}

registerProcessor('deckmix-pitch-shifter', DeckMixPitchShifterProcessor);
