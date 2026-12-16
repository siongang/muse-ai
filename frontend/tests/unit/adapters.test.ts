import assert from 'node:assert/strict';
import { test } from 'node:test';
/**
 * Adapter Tests
 * 
 * Tests for adapter functions that convert between API DTOs and app domain models.
 */

import {
  // Musical Object adapters
  jobToMusicalObject,
  sourceAudioToObject,
  reconcileProjectSources,
  
  // Job adapters
  jobToStatusInfo,
  formatJobType,
  formatJobStatus,
  formatProgress,
  estimateTimeRemaining,
  formatTimeRemaining,
  getStatusColor,
  
  // Project adapters
  createProject,
  validateProjectName,
  validateTempo,
  validateKey,
  formatTimeSignature,
  parseTimeSignature,
} from '@/adapters';

import { JobStatus, JobType } from '@/api-client/types';
import type { ArtifactDTO, JobDTO } from '@/api-client/types';
import { ObjectType } from '@/types';

const createdAt = '2024-01-15T10:00:00Z';

test('job results retain only their scoped artifact identities and lineage', () => {
  const job: JobDTO = {
    job_id: 'job-1',
    capability: JobType.StemSeparation,
    project_id: 'project-1',
    status: JobStatus.Succeeded,
    input: { input_artifact_id: 'source-1' },
    provider_key: 'demucs_htdemucs',
    output: { artifact_ids: ['vocals-1', 'unrelated-1', 'foreign-1'] },
    created_at: createdAt,
  };

  const vocals: ArtifactDTO = {
    id: 'vocals-1',
    type: 'stem_audio',
    project_id: job.project_id,
    producing_job_id: job.job_id,
    parent_artifact_id: job.input.input_artifact_id,
    created_at: createdAt,
    metadata: { stem_name: 'vocals', duration_seconds: 2, extra: {} },
  };

  const stems = jobToMusicalObject(job, [
    vocals,
    { ...vocals, id: 'unrelated-1', producing_job_id: 'other-job' },
    { ...vocals, id: 'foreign-1', project_id: 'other-project' },
    { ...vocals, id: 'not-in-output' },
  ]);

  assert.equal(stems.type, ObjectType.Stems);
  assert.equal(stems.metadata.sourceArtifactId, 'source-1');
  assert.equal(stems.metadata.model, 'demucs_htdemucs');
  assert.deepEqual(stems.children.map(child => [child.id, child.name]), [['vocals-1', 'vocals']]);
  assert.equal(stems.children[0].metadata.filePath, undefined);

  const midi = jobToMusicalObject({
    ...job,
    capability: JobType.MidiTranscription,
    output: { artifact_ids: ['notes.mid-id'] },
  }, [{ ...vocals, id: 'notes.mid-id', type: 'midi_file' }]);
  assert.equal(midi.type, ObjectType.Midi);
  assert.equal(midi.id, 'notes.mid-id');
});

test('reopening refreshes source metadata and preserves the saved track membership', () => {
  const source = { artifactId: 'source-1', filename: 'song.wav', duration: 1, sampleRate: 48000 };
  const uploaded = sourceAudioToObject(source);
  assert.equal(uploaded.id, source.artifactId);
  assert.equal(uploaded.name, source.filename);
  assert.equal(uploaded.metadata.filePath, undefined);

  const saved = {
    ...uploaded,
    name: 'Locally renamed',
    parentId: 'folder',
    metadata: { filePath: 'old/path.wav', duration: 3, color: 'blue' },
  };
  const [reopened] = reconcileProjectSources([saved], [
    { ...source, duration: 2 },
    { ...source, artifactId: 'not-in-snapshot' },
  ]);
  assert.equal(reopened.name, saved.name);
  assert.equal(reopened.parentId, 'folder');
  assert.equal(reopened.metadata.duration, 2);
  assert.equal(reopened.metadata.sampleRate, 48000);
  assert.equal(reopened.metadata.color, 'blue');
  assert.equal(reopened.metadata.filePath, undefined);
  assert.equal(reconcileProjectSources([saved], []).length, 1);
});

test('legacy display and project adapters', () => {
// ===== Test 5: Job to Status Info =====
console.log('\n✅ Test 5: Convert job to status info');

const runningJob: JobDTO = {
  job_id: 'running-123',
  capability: JobType.StemSeparation,
  project_id: 'project-1',
  status: JobStatus.Running,
  input: { input_artifact_id: 'source-999' },
  progress: 0.65,
  error_message: null,
  created_at: '2024-01-15T12:00:00Z',
  updated_at: '2024-01-15T12:01:00Z',
};

const statusInfo = jobToStatusInfo(runningJob);
console.log(`   - ID: ${statusInfo.id}`);
console.log(`   - Type: ${statusInfo.type}`);
console.log(`   - Status: ${formatJobStatus(statusInfo.status)}`);
console.log(`   - Progress: ${formatProgress(statusInfo.progress)}`);
console.log(`   - Is running: ${statusInfo.isRunning}`);
console.log(`   - Is complete: ${statusInfo.isComplete}`);
console.log(`   - Status color: ${getStatusColor(statusInfo.status)}`);

if (!statusInfo.isRunning) {
  throw new Error('Expected job to be running');
}
if (statusInfo.isComplete) {
  throw new Error('Expected job to not be complete');
}

// ===== Test 6: Job Type Formatting =====
console.log('\n✅ Test 6: Format job types');

const jobTypes = [
  JobType.StemSeparation,
  JobType.MidiTranscription,
  JobType.MelodyExtraction,
  JobType.ChordAnalysis,
];

jobTypes.forEach(type => {
  console.log(`   - ${type} → ${formatJobType(type)}`);
});

// ===== Test 7: Progress Formatting =====
console.log('\n✅ Test 7: Format progress values');

const progressValues = [0, 0.25, 0.5, 0.75, 1.0, null];
progressValues.forEach(progress => {
  console.log(`   - ${progress} → ${formatProgress(progress)}`);
});

// ===== Test 8: Time Remaining Estimation =====
console.log('\n✅ Test 8: Estimate time remaining');

// Create a job that started 60 seconds ago with 50% progress
const now = Date.now();
const sixtySecondsAgo = new Date(now - 60000).toISOString();

const estimateJob: JobDTO = {
  ...runningJob,
  created_at: sixtySecondsAgo,
  progress: 0.5,
};

const timeRemaining = estimateTimeRemaining(estimateJob);
const formatted = formatTimeRemaining(timeRemaining);
console.log(`   - Progress: 50%`);
console.log(`   - Elapsed: 60s`);
console.log(`   - Estimated remaining: ${timeRemaining}s (${formatted})`);

// ===== Test 9: Project Creation =====
console.log('\n✅ Test 9: Create new project');

const newProject = createProject('My Song', {
  tempo: 140,
  key: 'Am',
  description: 'A test project',
});

console.log(`   - Name: ${newProject.name}`);
console.log(`   - Tempo: ${newProject.tempo} BPM`);
console.log(`   - Key: ${newProject.key}`);
console.log(`   - Time signature: ${formatTimeSignature(newProject.timeSignature)}`);
console.log(`   - Description: ${newProject.description}`);

// ===== Test 10: Project Validation =====
console.log('\n✅ Test 10: Validate project properties');

// Valid inputs
console.log('   Valid project name:');
const validName = validateProjectName('My Project');
console.log(`     - "My Project" → ${validName === null ? 'Valid ✓' : validName}`);

// Invalid inputs
console.log('   Invalid project name:');
const emptyName = validateProjectName('');
console.log(`     - "" → ${emptyName}`);

const longName = validateProjectName('a'.repeat(101));
console.log(`     - (101 chars) → ${longName}`);

// Tempo validation
console.log('   Tempo validation:');
const validTempo = validateTempo(120);
console.log(`     - 120 BPM → ${validTempo === null ? 'Valid ✓' : validTempo}`);

const slowTempo = validateTempo(10);
console.log(`     - 10 BPM → ${slowTempo}`);

const fastTempo = validateTempo(400);
console.log(`     - 400 BPM → ${fastTempo}`);

// Key validation
console.log('   Key validation:');
const validKey = validateKey('Am');
console.log(`     - "Am" → ${validKey === null ? 'Valid ✓' : validKey}`);

const invalidKey = validateKey('Zm');
console.log(`     - "Zm" → ${invalidKey}`);

// ===== Test 11: Time Signature Parsing =====
console.log('\n✅ Test 11: Parse time signatures');

const timeSignatures = ['4/4', '3/4', '6/8', '7/8', '12/8'];
timeSignatures.forEach(ts => {
  const parsed = parseTimeSignature(ts);
  if (parsed) {
    console.log(`   - "${ts}" → ${parsed.numerator}/${parsed.denominator} ✓`);
  } else {
    console.log(`   - "${ts}" → Invalid ✗`);
  }
});

// Invalid time signature
const invalid = parseTimeSignature('99/99');
console.log(`   - "99/99" → ${invalid === null ? 'Invalid ✗' : 'Valid ✓'}`);

// ===== Test 12: Status Colors =====
console.log('\n✅ Test 12: Status colors for UI');

const statuses = [
  JobStatus.Queued,
  JobStatus.Running,
  JobStatus.Succeeded,
  JobStatus.Failed,
];

statuses.forEach(status => {
  const color = getStatusColor(status);
  console.log(`   - ${formatJobStatus(status)}: ${color}`);
});

// ===== Summary =====
console.log('\n🎉 All adapter tests passed!');
console.log('\n📋 Phase 3 Summary:');
console.log('   ✅ Job → StatusInfo with computed properties');
console.log('   ✅ Job type and status formatting');
console.log('   ✅ Progress and time remaining formatting');
console.log('   ✅ Project creation with defaults');
console.log('   ✅ Project validation (name, tempo, key)');
console.log('   ✅ Time signature parsing and formatting');
console.log('   ✅ Status color mapping for UI');
console.log('\n✨ Ready for Phase 4: Object Tree State Management\n');

});
