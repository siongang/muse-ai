"""Tool for converting audio to MIDI."""
from typing import Dict, Any, Optional

from app.agent.tools.base import Tool
from app.core.constants import JobType
from app.agent.tools.job_submission import submit_artifact_job


class ConvertToMidiTool(Tool):
    """Convert audio to MIDI format."""
    
    name = "convert_to_midi"
    description = (
        "Convert an audio file to MIDI format. This detects notes in the audio "
        "and creates a MIDI file and structured note events. Creates a background job "
        "that may take 1-5 minutes. Returns a job_id to check status."
    )
    parameters = {
        "type": "object",
        "properties": {
            "input_artifact_id": {
                "type": "string",
                "description": "Source artifact UUID to convert"
            },
            "midi_tempo": {
                "type": "integer",
                "description": "Optional export tempo for the MIDI file (BPM).",
                "minimum": 30,
                "maximum": 300
            }
        },
        "required": ["input_artifact_id"]
    }
    returns = {
        "type": "object",
        "properties": {
            "job_id": {"type": "string"},
            "status": {"type": "string"},
            "message": {"type": "string"}
        }
    }
    
    def __init__(self, job_service, artifact_service):
        self.job_service = job_service
        self.artifact_service = artifact_service
    
    def execute(
        self,
        input_artifact_id: str,
        midi_tempo: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Create MIDI conversion job."""
        return submit_artifact_job(
            self.job_service,
            self.artifact_service,
            JobType.MIDI_TRANSCRIPTION,
            input_artifact_id,
            {"midi_tempo": midi_tempo},
        )
