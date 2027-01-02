// SPDX-License-Identifier: AGPL-3.0-only
// Where the audio of a brief comes from (E5 F5.2 Behavior 5, T5.2-06). The worker stores it at
// `t/{tenant_id}/tts/{brief_id}.mp3` (T5.2-04), and the device prefetches it through a presigned URL and keeps it for
// offline play (T5.2-08). Neither exists yet, so the player asks this one function, and those tasks replace its body:
// until then a test build plays a bundled tone for any brief with audio, and a store build has no audio, so its player
// shows the transcript.
import type { AudioSource } from 'expo-audio';
import fixture from '../../assets/brief-fixture.mp3';
import { isTestBuild } from '../variant';

/** The columns of `briefs` that say where its audio is. */
export interface BriefAudioRow {
  id: string;
  audio_object_key: string | null;
}

/** What `expo-audio` plays for a brief, or `null` when the audio is not on this device. */
export function briefAudioSource(brief: BriefAudioRow): AudioSource {
  if (brief.audio_object_key === null) return null;
  return isTestBuild() ? fixture : null;
}
