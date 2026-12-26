/** The reminder's bell: C, E, G and the C above, each ringing into the next. No imports. */
export const BELL = [523.25, 659.25, 783.99, 1046.5].map((pitch, index) => ({
  pitch,
  at: index * 0.16,
  length: index === 3 ? 1.6 : 0.9,
}));

/** A bell is a note and quieter ones above it, which die away sooner. */
export const PARTIALS = [
  { times: 1, loud: 0.11, lasts: 1 },
  { times: 2, loud: 0.035, lasts: 0.6 },
  { times: 3, loud: 0.014, lasts: 0.35 },
];

export const BELL_SECONDS = Math.max(...BELL.map(({ at, length }) => at + length));
