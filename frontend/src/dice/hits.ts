// The sound of a throw: one short clack per knock, set to the moment the picture shows it. Made with Web Audio, no file.
import type { Throw } from './throw';

const MAX_KNOCKS = 40;

/** Sets all knocks of a throw on `audio`, beginning at `from` seconds of its clock. Returns what stops them. */
export function soundThrow(audio: BaseAudioContext, out: AudioNode, thrown: Throw, mood: 'crit' | 'fumble' | null, random: () => number, from: number): () => void {
  const all = audio.createGain();
  all.connect(out);
  const noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.05), audio.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * Math.exp((-7 * i) / data.length);
  const sources: AudioScheduledSourceNode[] = [];
  const play = (source: AudioScheduledSourceNode, through: AudioNode[], gain: AudioParam, peak: number, at: number, seconds: number) => {
    gain.setValueAtTime(peak, at);
    gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    [source, ...through, all].reduce((a: AudioNode, b: AudioNode) => a.connect(b));
    source.start(at);
    source.stop(at + seconds);
    sources.push(source);
  };
  const knocks = [...thrown.hits].sort((a, b) => b.force - a.force).slice(0, MAX_KNOCKS);
  for (const hit of knocks) {
    const at = from + hit.ms / 1000, loud = 0.02 + 0.14 * hit.force;
    const click = audio.createBufferSource(), band = audio.createBiquadFilter(), g = audio.createGain();
    click.buffer = noise;
    band.type = 'bandpass'; band.frequency.value = 1900 + random() * 1500; band.Q.value = 1.1;
    play(click, [band, g], g.gain, loud, at, 0.045);
    // The table under it.
    const wood = audio.createOscillator(), w = audio.createGain();
    wood.frequency.value = 190 + random() * 90;
    play(wood, [w], w.gain, loud * 0.55, at, 0.06);
  }
  if (mood === 'fumble') {
    const thud = audio.createOscillator(), g = audio.createGain(), at = from + thrown.settledMs / 1000;
    thud.frequency.setValueAtTime(95, at);
    thud.frequency.exponentialRampToValueAtTime(48, at + 0.22);
    play(thud, [g], g.gain, 0.2, at, 0.3);
  }
  return () => { for (const s of sources) try { s.stop(); } catch { /* over already */ } all.disconnect(); };
}
