/** What rings on this device. */
import { app } from "./app";
import { buzz } from "./kept";

/** Only a tap may start sound in a browser, so it is made ready by one. */
let audio: AudioContext | undefined;
export function readyBell() {
  try { audio ??= new AudioContext(); void audio.resume(); } catch { /* it still shakes and shows */ }
}

export function ring() {
  buzz([300, 150, 300, 150, 300]);
  if (app?.ring) { app.ring(); return; }
  // An older app of Deck lets it start without a tap, but it is as loud as the music there.
  readyBell();
  if (!audio) return;
  for (const at of [0, 0.45, 0.9]) {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.25, audio.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + at + 0.35);
    tone.connect(gain).connect(audio.destination);
    tone.start(audio.currentTime + at);
    tone.stop(audio.currentTime + at + 0.36);
  }
}
