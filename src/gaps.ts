// Finds the silences in a recording: the places where one set ended and the
// next had not started yet. A DJ who takes over by mixing out of the previous
// one leaves no gap, so this finds the hard cuts only.

import { energyToLufs, HOP_SECONDS } from './loudness.ts';

/** A stretch of the recording, from block `start` up to but not including block `end`. */
export interface BlockRange {
  start: number;
  end: number;
}

/** How far below the loud parts of the recording counts as silence. */
const SILENCE_BELOW_LOUD_DB = 35;
/** Shorter silences are part of the music: the pause before a drop, the end of a breakdown. */
const MIN_GAP_SECONDS = 3;
/** Sound shorter than this between two silences is noise in the gap, not a set. */
const MIN_SOUND_BLOCKS = Math.round(30 / HOP_SECONDS);

/**
 * Silences of a few seconds or more, however short the sound between them,
 * given the K-weighted energy per 100 ms block. Silence is measured against
 * the loud parts of the recording, so the noise of an open line counts as it.
 */
function findSilences(blocks: Float64Array): BlockRange[] {
  const n = blocks.length;
  // Loudness over 400 ms, so that a single quiet block between two beats does not count.
  const level = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, i - 1);
    const to = Math.min(n, i + 3);
    let sum = 0;
    for (let k = from; k < to; k++) sum += blocks[k];
    level[i] = energyToLufs(sum / (to - from));
  }
  const loud = Float32Array.from(level).sort()[Math.floor(n * 0.9)];
  const threshold = loud - SILENCE_BELOW_LOUD_DB;

  const gaps: BlockRange[] = [];
  const minGap = Math.round(MIN_GAP_SECONDS / HOP_SECONDS);
  for (let i = 0; i < n; ) {
    if (level[i] >= threshold) {
      i++;
      continue;
    }
    let end = i;
    while (end < n && level[end] < threshold) end++;
    if (end - i >= minGap) gaps.push({ start: i, end });
    i = end;
  }
  return gaps;
}

/** The gaps between sets: the silences, with any blip of sound between two of them taken in. */
export function findGaps(blocks: Float64Array): BlockRange[] {
  const gaps: BlockRange[] = [];
  for (const silence of findSilences(blocks)) {
    const previous = gaps[gaps.length - 1];
    if (previous && silence.start - previous.end < MIN_SOUND_BLOCKS) previous.end = silence.end;
    else gaps.push(silence);
  }
  return gaps;
}

/**
 * The recording without the silence at its start and end. A short sound out
 * there, such as a cable being plugged in, goes with it, but only when the
 * silence between it and the music is longer than the sound: nobody asked for
 * this cut, so a spoken intro and the pause after it are left alone.
 */
export function withoutSilentEnds(blocks: Float64Array): BlockRange {
  const silences = findSilences(blocks);
  const passes = (sound: number, silence: BlockRange) => sound < MIN_SOUND_BLOCKS && sound < silence.end - silence.start;
  let start = 0;
  for (const silence of silences) {
    if (!passes(silence.start - start, silence)) break;
    start = silence.end;
  }
  let end = blocks.length;
  for (const silence of silences.reverse()) {
    if (silence.start < start || !passes(end - silence.end, silence)) break;
    end = silence.start;
  }
  return { start, end };
}

/** The parts of `range` that are not in any gap: the stretches with music in them. */
export function soundBetween(gaps: BlockRange[], range: BlockRange): BlockRange[] {
  const parts: BlockRange[] = [];
  let from = range.start;
  for (const gap of gaps) {
    if (gap.end <= range.start || gap.start >= range.end) continue;
    if (gap.start > from) parts.push({ start: from, end: gap.start });
    from = Math.max(from, gap.end);
  }
  if (from < range.end) parts.push({ start: from, end: range.end });
  return parts;
}
