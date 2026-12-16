"use client";

import { getPreferences } from "@/lib/preferences";

/**
 * Tiny WebAudio synth for interface cues.
 *
 * No audio files: every cue is a couple of oscillators with short envelopes,
 * which keeps the bundle small and fits the terminal aesthetic. The context
 * is created lazily on the first user gesture because browsers block audio
 * before interaction.
 */
export type SoundCue = "send" | "receive" | "mention" | "queued" | "error" | "install";

type Note = {
  frequency: number;
  start: number;
  duration: number;
  gain: number;
  type: OscillatorType;
};

const CUES: Record<SoundCue, { notes: Note[]; enabledByDefault: boolean }> = {
  send: {
    enabledByDefault: true,
    notes: [{ frequency: 620, start: 0, duration: 0.08, gain: 0.06, type: "square" }],
  },
  receive: {
    enabledByDefault: true,
    notes: [
      { frequency: 480, start: 0, duration: 0.08, gain: 0.05, type: "triangle" },
      { frequency: 720, start: 0.07, duration: 0.1, gain: 0.045, type: "triangle" },
    ],
  },
  mention: {
    enabledByDefault: true,
    notes: [
      { frequency: 780, start: 0, duration: 0.09, gain: 0.06, type: "sine" },
      { frequency: 1040, start: 0.09, duration: 0.14, gain: 0.05, type: "sine" },
    ],
  },
  queued: {
    enabledByDefault: true,
    notes: [{ frequency: 300, start: 0, duration: 0.12, gain: 0.04, type: "sawtooth" }],
  },
  error: {
    enabledByDefault: true,
    notes: [
      { frequency: 200, start: 0, duration: 0.12, gain: 0.06, type: "sawtooth" },
      { frequency: 150, start: 0.12, duration: 0.16, gain: 0.05, type: "sawtooth" },
    ],
  },
  install: {
    enabledByDefault: true,
    notes: [
      { frequency: 520, start: 0, duration: 0.08, gain: 0.05, type: "sine" },
      { frequency: 660, start: 0.08, duration: 0.08, gain: 0.05, type: "sine" },
      { frequency: 880, start: 0.16, duration: 0.12, gain: 0.05, type: "sine" },
    ],
  },
};

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }

  const Builder = window.AudioContext;
  if (!Builder) {
    return null;
  }

  if (!context) {
    try {
      context = new Builder();
    } catch {
      return null;
    }
  }

  return context;
}

/** Call from a pointer/keyboard handler so later cues are allowed to play. */
export function unlockAudio(): void {
  const current = getContext();
  if (current && current.state === "suspended") {
    void current.resume().catch(() => undefined);
  }
}

export function playSound(cue: SoundCue): void {
  const preferences = getPreferences();
  if (!preferences.sound) {
    return;
  }

  const current = getContext();
  if (!current) {
    return;
  }

  if (current.state === "suspended") {
    void current.resume().catch(() => undefined);
  }

  const now = current.currentTime;
  for (const note of CUES[cue].notes) {
    const oscillator = current.createOscillator();
    const gain = current.createGain();

    oscillator.type = note.type;
    oscillator.frequency.setValueAtTime(note.frequency, now + note.start);

    gain.gain.setValueAtTime(0.0001, now + note.start);
    gain.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

    oscillator.connect(gain).connect(current.destination);
    oscillator.start(now + note.start);
    oscillator.stop(now + note.start + note.duration + 0.02);
  }
}
