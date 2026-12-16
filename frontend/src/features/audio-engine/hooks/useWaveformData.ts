/**
 * useWaveformData Hook
 * 
 * React hook for fetching waveform visualization data.
 */

"use client";

import { useEffect, useState } from 'react';

import { getProjectAudioWaveform, type WaveformData } from '@/api-client/endpoints/audio';

export type { WaveformData } from '@/api-client/endpoints/audio';

export interface UseWaveformDataResult {
  /** Waveform peak data */
  data: WaveformData | null;
  /** Loading state */
  loading: boolean;
  /** Error message */
  error: string | null;
}

/**
 * Hook for fetching waveform data
 * 
 * Fetches waveform visualization data from the backend.
 * Caches results in component state.
 * 
 * @param projectId - Project ID
 * @param artifactId - Source artifact ID
 * @param level - Zoom level (samples per second)
 * @returns Waveform data and loading state
 */
export function useWaveformData(
  projectId: string,
  artifactId: string,
  level: number = 512
): UseWaveformDataResult {
  const requestKey = projectId && artifactId ? `${projectId}:${artifactId}:${level}` : null;
  const [result, setResult] = useState<{
    key: string | null;
    data: WaveformData | null;
    error: string | null;
  }>({
    key: null,
    data: null,
    error: null,
  });
  
  useEffect(() => {
    if (!requestKey) {
      return;
    }

    const controller = new AbortController();

    // Fetch waveform data
    getProjectAudioWaveform(projectId, artifactId, level, { signal: controller.signal })
      .then((waveformData) => {
        if (controller.signal.aborted) return;
        setResult({
          key: requestKey,
          data: waveformData,
          error: null,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) {
          return;
        }
        console.error('Failed to fetch waveform data:', err);
        setResult({
          key: requestKey,
          data: null,
          error: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      controller.abort();
    };
  }, [projectId, artifactId, level, requestKey]);

  if (!requestKey) {
    return { data: null, loading: false, error: null };
  }

  const isCurrentResult = result.key === requestKey;
  
  return {
    data: isCurrentResult ? result.data : null,
    loading: !isCurrentResult,
    error: isCurrentResult ? result.error : null,
  };
}
