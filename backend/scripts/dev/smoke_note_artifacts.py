"""Run real Basic Pitch through isolated upload/job/artifact APIs on authored tones.

Run from the repository root with the piano runtime installed:
PYTHONPATH=backend backend/venv/bin/python backend/scripts/dev/smoke_note_artifacts.py --output /tmp/note-smoke.json

No external recording is used. Only broker enqueue is replaced by direct task execution.
This exercises readable outputs and provenance, not transcription accuracy or broker recovery.
"""
import argparse
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('/tmp/musicai-note-smoke.json'))
    report = parser.parse_args().output.resolve()
    import os, tempfile, pathlib, math, wave, struct, json, hashlib, time
    from io import BytesIO
    scratch=pathlib.Path(tempfile.mkdtemp(prefix='musicai-note-smoke-'))
    os.environ['DATABASE_URL']=f'sqlite:///{scratch}/smoke.db'
    os.environ['STORAGE_ROOT']=str(scratch/'storage')
    os.environ['MUSICAI_MIDI_TRANSCRIPTION_PROVIDER']='basic_pitch_v2'
    source=scratch/'authored-triad.wav'
    rate=22050
    samples=[]
    for i in range(2*rate):
     t=i/rate; value=0.0
     for start,end,pitch in [(0.15,0.55,60),(.7,1.1,64),(1.25,1.65,67)]:
      if start<=t<end:
       envelope=min(1,(t-start)/.02,(end-t)/.04)
       freq=440*2**((pitch-69)/12)
       value=.25*envelope*(math.sin(2*math.pi*freq*t)+.2*math.sin(4*math.pi*freq*t))
     samples.append(struct.pack('<h',int(value*32767)))
    with wave.open(str(source),'wb') as stream:
     stream.setnchannels(1);stream.setsampwidth(2);stream.setframerate(rate);stream.writeframes(b''.join(samples))
    from alembic import command
    from alembic.config import Config
    from fastapi.testclient import TestClient
    from mido import MidiFile
    command.upgrade(Config(str(Path(__file__).resolve().parents[3] / "alembic.ini")), "head")
    from app.main import app
    from app.tasks import job_tasks
    job_tasks.process_audio_job.delay=lambda job_id: None
    started=time.monotonic()
    with TestClient(app) as client:
     r=client.post('/api/projects',json={'name':'Authored note artifact smoke'});assert r.status_code==201,r.text
     project=r.json()['id'];root=f'/api/projects/{project}'
     r=client.post(root+'/artifacts/source-audio',files={'file':('authored-triad.wav',source.read_bytes(),'audio/wav')});assert r.status_code==201,r.text
     artifact=r.json()['artifact_id']
     r=client.post(root+'/jobs',json={'capability':'midi_transcription','input':{'input_artifact_id':artifact},'params':{'provider_key':'basic_pitch_v2'}});assert r.status_code==201,r.text
     job=r.json()['job_id'];result=job_tasks.process_audio_job.run(job);assert result['status']=='succeeded',result
     records=[]
     for output_id in result['output_artifact_ids']:
      endpoint=root+'/artifacts/'+output_id
      record=client.get(endpoint).json();data=client.get(endpoint+'/download').content
      assert record['parent_artifact_id']==artifact and record['producing_job_id']==job
      if record['type']=='midi_file':
       midi=MidiFile(file=BytesIO(data));assert midi.tracks
       detail={'tracks':len(midi.tracks),'note_on_events':sum(msg.type=='note_on' and msg.velocity>0 for tr in midi.tracks for msg in tr)}
      else:
       payload=json.loads(data);assert payload['schema_version']==1
       detail={'note_count':len(payload['notes']),'note_end_semantics':payload['note_end_semantics']}
      records.append({'type':record['type'],'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'metadata':record['metadata'],'readback':detail})
     evidence={'fixture':'Original authored 2-second three-tone PCM WAV; synthesis is not a piano-quality benchmark','source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'source_duration_seconds':2,'provider':'basic_pitch_v2','execution':'Real installed provider, real FFmpeg conversion, isolated SQLite/storage; only broker enqueue replaced with direct task invocation','elapsed_seconds':round(time.monotonic()-started,3),'outputs':records,'limits':'No note-accuracy, production database, concurrency, broker, browser playback or optional-model adoption claim'}
     target=report;target.parent.mkdir(parents=True,exist_ok=True);target.write_text(json.dumps(evidence,indent=2)+'\n')
     print(json.dumps({'evidence':str(target),'outputs':[r['readback'] for r in records],'elapsed_seconds':evidence['elapsed_seconds']}))


if __name__ == '__main__':
    main()
