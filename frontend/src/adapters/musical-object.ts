/**
 * Musical Object Adapters
 * 
 * Converts API DTOs to MusicalObject domain models.
 * These adapters decouple the API shape from the app logic.
 */

import type { ArtifactDTO, JobDTO, TreeSnapshotDTO } from '@/api-client/types';
import type { ProjectSourceAudio } from '@/api-client/endpoints/audio';
import type {
  MusicalObject,
  AudioObject,
  MidiObject,
  StemsObject,
} from '@/types';
import { ObjectType } from '@/types';

/** Convert a job and its resolved, project-scoped result artifacts to a studio object. */
export function jobToMusicalObject(job: JobDTO, artifacts: readonly ArtifactDTO[] = []): MusicalObject {
  const baseObject = {
    id: job.job_id,
    createdAt: new Date(job.created_at),
    updatedAt: new Date(job.updated_at ?? job.created_at),
  };
  const sourceArtifactId = job.input.input_artifact_id;
  const outputIds = new Set(job.output?.artifact_ids ?? []);
  const results = artifacts.filter(artifact => outputIds.has(artifact.id)
    && artifact.project_id === job.project_id
    && artifact.parent_artifact_id === sourceArtifactId
    && artifact.producing_job_id === job.job_id);

  if (job.capability === 'stem_separation') {
    const children: AudioObject[] = results
      .filter(artifact => artifact.type === 'stem_audio')
      .map(artifact => ({
        id: artifact.id,
        name: artifact.metadata.stem_name || 'Stem',
        type: ObjectType.Audio,
        parentId: job.job_id,
        children: [],
        metadata: {
          duration: artifact.metadata.duration_seconds ?? undefined,
          sampleRate: artifact.metadata.sample_rate ?? undefined,
          channels: artifact.metadata.channels ?? undefined,
          stemType: artifact.metadata.stem_name ?? undefined,
        },
        createdAt: new Date(artifact.created_at),
        updatedAt: new Date(artifact.created_at),
      }));
    const stems: StemsObject = {
      ...baseObject,
      name: 'Stems',
      type: ObjectType.Stems,
      parentId: null,
      children,
      metadata: { sourceArtifactId, model: job.provider_key ?? undefined, stemCount: children.length, jobId: job.job_id },
    };
    return stems;
  }

  const midi = results.find(artifact => artifact.type === 'midi_file');
  if (midi || job.capability === 'midi_transcription' || job.capability === 'melody_extraction') {
    const object: MidiObject = {
      ...baseObject,
      id: midi?.id ?? job.job_id,
      name: 'MIDI transcription',
      type: ObjectType.Midi,
      parentId: null,
      children: [],
      metadata: { duration: midi?.metadata.duration_seconds ?? undefined, sourceArtifactId, jobId: job.job_id },
    };
    return object;
  }

  return {
    ...baseObject,
    name: `Job ${job.job_id}`,
    type: ObjectType.Audio,
    parentId: null,
    children: [],
    metadata: { jobId: job.job_id, capability: job.capability, sourceArtifactId },
  };
}

/**
 * Convert MusicalObject to API format
 * 
 * This is used when we need to send app objects back to the API
 * (less common, but included for completeness).
 * 
 * @param object - MusicalObject from app
 * @returns API-compatible object format
 */
export function musicalObjectToApi(object: MusicalObject): Record<string, unknown> {
  return {
    id: object.id,
    name: object.name,
    type: object.type,
    parent_id: object.parentId,
    metadata: object.metadata,
    created_at: object.createdAt.toISOString(),
    updated_at: object.updatedAt.toISOString(),
  };
}

/** Serialize the studio's existing multi-root tree format. */
export function createProjectTree(objects: MusicalObject[]): TreeSnapshotDTO {
  return { objects: Object.fromEntries(objects.map(object => [object.id, musicalObjectToApi(object)])), root_id: null };
}

/**
 * API object shape stored in tree snapshot (matches musicalObjectToApi output)
 */
export interface ApiTreeObject {
  id: string;
  name: string;
  type: string;
  parent_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/**
 * Convert API tree object to MusicalObject (for loading tree from backend)
 */
export function apiObjectToMusicalObject(obj: ApiTreeObject): MusicalObject {
  const type =
    typeof obj.type === 'string' && Object.values(ObjectType).includes(obj.type as ObjectType)
      ? (obj.type as ObjectType)
      : ObjectType.Audio;
  return {
    id: obj.id,
    name: obj.name,
    type,
    parentId: obj.parent_id,
    children: [],
    metadata: obj.metadata ?? {},
    createdAt: new Date(obj.created_at),
    updatedAt: new Date(obj.updated_at),
  };
}

/** Project media and upload responses share the same artifact identity and audio fields. */
export function sourceAudioToObject(source: ProjectSourceAudio): AudioObject {
  const createdAt = source.createdAt ? new Date(source.createdAt) : new Date();
  return {
    id: source.artifactId,
    name: source.filename,
    type: ObjectType.Audio,
    parentId: null,
    children: [],
    metadata: {
      duration: source.duration,
      sampleRate: source.sampleRate,
      channels: source.channels,
      format: source.format,
    },
    createdAt,
    updatedAt: createdAt,
  };
}

/** Refresh media metadata without changing track membership, local names, or tree order. */
export function reconcileProjectSources(
  objects: MusicalObject[],
  sources: readonly ProjectSourceAudio[],
): MusicalObject[] {
  const byId = new Map(sources.map(source => [source.artifactId, source]));
  return objects.map(object => {
    if (object.type !== ObjectType.Audio) return object;
    const source = byId.get(object.id);
    if (!source) return object;
    const metadata = { ...object.metadata, ...sourceAudioToObject(source).metadata };
    delete metadata.filePath;
    return { ...object, metadata };
  });
}

/**
 * Extract file paths from MusicalObject
 * 
 * Helper to get all downloadable file paths from an object.
 * Useful for displaying download links or loading audio.
 * 
 * @param object - MusicalObject
 * @returns Array of file paths
 */
export function extractFilePaths(object: MusicalObject): string[] {
  const paths: string[] = [];
  
  // Add object's own file path if it exists
  const filePath = object.metadata.filePath;
  if (typeof filePath === 'string') {
    paths.push(filePath);
  }
  
  // Recursively add children's file paths
  for (const child of object.children) {
    paths.push(...extractFilePaths(child));
  }
  
  return paths;
}

/**
 * Check if a MusicalObject has downloadable content
 * 
 * @param object - MusicalObject
 * @returns true if object has file paths
 */
export function hasDownloadableContent(object: MusicalObject): boolean {
  return extractFilePaths(object).length > 0;
}
