"""Tool for separating audio into stems."""
from typing import Dict, Any

from app.agent.tools.base import Tool
from app.core.constants import JobType
from app.agent.tools.job_submission import submit_artifact_job


class SeparateStemsTool(Tool):
    """Separate audio into individual stems (vocals, drums, bass, other)."""
    
    name = "separate_stems"
    description = (
        "Separate an audio file into individual stems: vocals, drums, bass, and other. "
        "This creates a background job that may take 1-5 minutes to complete. "
        "Returns a job_id that can be checked with get_job_status."
    )
    parameters = {
        "type": "object",
        "properties": {
            "input_artifact_id": {
                "type": "string",
                "description": "Source artifact UUID to process"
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
    
    def execute(self, input_artifact_id: str) -> Dict[str, Any]:
        """Create stem separation job."""
        return submit_artifact_job(
            self.job_service,
            self.artifact_service,
            JobType.STEM_SEPARATION,
            input_artifact_id,
        )
