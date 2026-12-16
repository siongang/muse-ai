import { apiClient, type RequestOptions } from '../client';
import type { ArtifactDTO, SourceAudioUploadResponse } from '../types';

/** Source metadata consumed by the studio. Its identity is the artifact ID. */
export interface ProjectSourceAudio {
  artifactId: string;
  filename: string;
  createdAt?: string;
  duration?: number;
  sampleRate?: number;
  channels?: number;
  format?: string;
}

export interface WaveformData {
  artifact_id: string;
  level: number;
  duration: number;
  channels: number;
  peaks: Array<{ min: number; max: number }>;
}

function artifactsPath(projectId: string) {
  return `/projects/${encodeURIComponent(projectId)}/artifacts`;
}

function artifactPath(projectId: string, artifactId: string) {
  return `${artifactsPath(projectId)}/${encodeURIComponent(artifactId)}`;
}

function sourceAudioFromArtifact(artifact: ArtifactDTO): ProjectSourceAudio {
  if (artifact.type !== 'audio_file') {
    throw new Error('The requested artifact is not a source recording.');
  }

  const { extra, duration_seconds, sample_rate, channels } = artifact.metadata;
  const filename = extra.filename ?? extra.original_filename;
  return {
    artifactId: artifact.id,
    filename: typeof filename === 'string' && filename ? filename : 'Untitled recording',
    createdAt: artifact.created_at,
    duration: duration_seconds ?? undefined,
    sampleRate: sample_rate ?? undefined,
    channels: channels ?? undefined,
    format: typeof extra.original_format === 'string' ? extra.original_format : undefined,
  };
}

export async function listProjectAudio(
  projectId: string,
  options?: { limit?: number; offset?: number; signal?: AbortSignal },
): Promise<ProjectSourceAudio[]> {
  async function page(limit: number, offset: number) {
    const params = new URLSearchParams({ artifact_type: 'audio_file', limit: String(limit), offset: String(offset) });
    return apiClient.get<ArtifactDTO[]>(`${artifactsPath(projectId)}?${params}`, { signal: options?.signal });
  }

  const pageSize = 100;
  if (options?.limit !== undefined || options?.offset !== undefined) {
    return (await page(options.limit ?? pageSize, options.offset ?? 0)).map(sourceAudioFromArtifact);
  }

  const sources: ProjectSourceAudio[] = [];
  let offset = 0;
  for (;;) {
    const artifacts = await page(pageSize, offset);
    sources.push(...artifacts.map(sourceAudioFromArtifact));
    if (artifacts.length < pageSize) return sources;
    offset += artifacts.length;
  }
}

export async function uploadProjectAudio(
  projectId: string,
  file: File,
  options?: RequestOptions,
): Promise<ProjectSourceAudio> {
  const source = await apiClient.uploadFile<SourceAudioUploadResponse>(
    `${artifactsPath(projectId)}/source-audio`, file, undefined, options,
  );
  return {
    artifactId: source.artifact_id,
    filename: source.filename,
    duration: source.duration ?? undefined,
    sampleRate: source.sample_rate ?? undefined,
    channels: source.channels ?? undefined,
    format: source.format ?? undefined,
  };
}

export function getProjectArtifact(projectId: string, artifactId: string, options?: RequestOptions): Promise<ArtifactDTO> {
  return apiClient.get<ArtifactDTO>(artifactPath(projectId, artifactId), options);
}

export async function getProjectAudio(
  projectId: string, artifactId: string, options?: RequestOptions,
): Promise<ProjectSourceAudio> {
  return sourceAudioFromArtifact(await getProjectArtifact(projectId, artifactId, options));
}

/** Same-origin URL for the playback engine and browser download links. */
export function projectAudioDownloadUrl(projectId: string, artifactId: string): string {
  return `/api${artifactPath(projectId, artifactId)}/download`;
}

export function downloadProjectAudio(projectId: string, artifactId: string, options?: RequestOptions): Promise<Blob> {
  return apiClient.downloadFile(`${artifactPath(projectId, artifactId)}/download`, options);
}

export function getProjectAudioWaveform(
  projectId: string, artifactId: string, level = 512, options?: RequestOptions,
): Promise<WaveformData> {
  const query = new URLSearchParams({ level: String(level) });
  return apiClient.get<WaveformData>(`${artifactPath(projectId, artifactId)}/waveform?${query}`, options);
}
