let ctx: AudioContext | null = null;
let muted = false;

function context() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

export function isMuted() {
  return muted;
}

export function setMuted(next: boolean) {
  muted = next;
}

export async function unlockAudio() {
  const audio = context();
  if (!audio) return;
  if (audio.state === "suspended") {
    try {
      await audio.resume();
    } catch {
      /* autoplay policy */
    }
  }
}

export function playThump() {
  if (muted) return;
  const audio = context();
  if (!audio) return;
  const now = audio.currentTime;

  const osc = audio.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(90, now);
  osc.frequency.exponentialRampToValueAtTime(28, now + 0.48);

  const sub = audio.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(46, now);
  sub.frequency.exponentialRampToValueAtTime(22, now + 0.55);

  const oscGain = audio.createGain();
  oscGain.gain.setValueAtTime(0.0001, now);
  oscGain.gain.exponentialRampToValueAtTime(0.72, now + 0.018);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

  const subGain = audio.createGain();
  subGain.gain.setValueAtTime(0.0001, now);
  subGain.gain.exponentialRampToValueAtTime(0.38, now + 0.02);
  subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);

  osc.connect(oscGain).connect(audio.destination);
  sub.connect(subGain).connect(audio.destination);
  osc.start(now);
  sub.start(now);
  osc.stop(now + 0.78);
  sub.stop(now + 0.85);

  const length = Math.floor(audio.sampleRate * 0.28);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 1.6);
  }
  const noise = audio.createBufferSource();
  noise.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(420, now);
  filter.frequency.exponentialRampToValueAtTime(180, now + 0.22);
  filter.Q.value = 0.7;
  const noiseGain = audio.createGain();
  noiseGain.gain.setValueAtTime(0.0001, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.28, now + 0.012);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
  noise.connect(filter).connect(noiseGain).connect(audio.destination);
  noise.start(now);
  noise.stop(now + 0.28);
}
