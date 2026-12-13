import { ReplayParseError } from '../parsers/types';

/** Little-endian 0x1CA2E27F: the magic number every .replay file starts with. */
export const REPLAY_MAGIC = 0x1ca2e27f;

export function isReplayHeader(head: Buffer): boolean {
  return head.length >= 4 && head.readUInt32LE(0) === REPLAY_MAGIC;
}

export function validateReplayHeader(buf: Buffer): void {
  if (!isReplayHeader(buf)) {
    throw new ReplayParseError('NOT_A_REPLAY', 'This file is not a valid Fortnite replay (bad file signature).');
  }
}

/** Keep only a safe display name: no directories, no control characters. */
export function safeDisplayName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'replay';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'replay.replay').slice(0, 160);
}
