"""
Project service for database operations.

Handles project CRUD, object tree snapshot (GET/PUT), and cascade delete
(project owns artifacts and jobs; deleting a project deletes their DB rows and storage).
"""
import shutil
import logging
from pathlib import Path
from typing import Optional, List, Dict, Any
from uuid import UUID, uuid5

from sqlalchemy.exc import IntegrityError

from sqlalchemy.orm import Session

from app.artifacts.schemas import ArtifactType
from app.models.artifact import Artifact
from app.models.project import Project
from app.models.job import Job
from app.core.constants import STORAGE_ROOT, AUDIO_DIR, JOBS_DIR

logger = logging.getLogger(__name__)


class ProjectService:
    """
    Service for project database operations and tree snapshot.
    """

    def __init__(self, db: Session):
        self.db = db

    def create_project(
        self,
        name: str,
        tempo: float = 120.0,
        key: str = "C",
        time_signature: Optional[Dict[str, int]] = None,
        description: Optional[str] = None,
        creation_key: UUID | None = None,
    ) -> Project:
        """Create a new project."""
        ts = time_signature or {"numerator": 4, "denominator": 4}
        project_id = uuid5(UUID("230ca9c3-8df7-4da3-832c-5bb34fdb9de3"), str(creation_key)) if creation_key else None
        if project_id:
            previous = self.get_project(project_id)
            if previous:
                return previous
        project = Project(
            id=project_id,
            name=name,
            tempo=tempo,
            key=key,
            time_signature=ts,
            description=description,
        )
        self.db.add(project)
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            previous = self.get_project(project_id) if project_id else None
            if previous:
                return previous
            raise
        self.db.refresh(project)
        logger.debug(f"Created project: {project.id} name={name}")
        return project

    def get_project(self, project_id: UUID) -> Optional[Project]:
        """Get a project by ID."""
        return self.db.query(Project).filter(Project.id == project_id).first()

    def list_projects(
        self,
        limit: int = 50,
        offset: int = 0,
    ) -> List[Project]:
        """List projects, newest first."""
        return (
            self.db.query(Project)
            .order_by(Project.updated_at.desc(), Project.id.desc())
            .limit(limit)
            .offset(offset)
            .all()
        )

    def original_recordings(self, projects: List[Project]) -> dict[UUID, dict]:
        """Resolve one saved recording per row without opening each project separately."""
        candidates = [p.id for p in projects if not p.tree_snapshot]
        if not candidates:
            return {}
        rows = self.db.query(Artifact.project_id, Artifact.id, Artifact.artifact_metadata).filter(
            Artifact.project_id.in_(candidates),
            Artifact.type == ArtifactType.AUDIO_FILE.value,
            Artifact.parent_artifact_id.is_(None),
            Artifact.producing_job_id.is_(None),
        )
        originals = {}
        seen = set()
        for project_id, artifact_id, metadata in rows:
            # An extra source can arrive before the multitrack snapshot does.
            if project_id in seen:
                originals.pop(project_id, None)
                continue
            seen.add(project_id)
            extra = (metadata or {}).get("extra") or {}
            if extra.get("import_fingerprint"):
                originals[project_id] = {
                    "artifact_id": artifact_id,
                    "filename": extra.get("filename"),
                    "duration": metadata.get("duration_seconds"),
                }
        return originals

    def update_project(
        self,
        project_id: UUID,
        name: Optional[str] = None,
        tempo: Optional[float] = None,
        key: Optional[str] = None,
        time_signature: Optional[Dict[str, int]] = None,
        description: Optional[str] = None,
        thumbnail: Optional[str] = None,
    ) -> Optional[Project]:
        """Update project fields (only provided fields)."""
        project = self.get_project(project_id)
        if not project:
            return None
        if name is not None:
            project.name = name
        if tempo is not None:
            project.tempo = tempo
        if key is not None:
            project.key = key
        if time_signature is not None:
            project.time_signature = time_signature
        if description is not None:
            project.description = description
        if thumbnail is not None:
            project.thumbnail = thumbnail
        self.db.commit()
        self.db.refresh(project)
        logger.debug(f"Updated project: {project_id}")
        return project

    def delete_project(self, project_id: UUID) -> bool:
        """
        Delete a project and all owned data.
        Removes project's artifact and job storage, then deletes project.
        Returns True if deleted.
        """
        project = self.get_project(project_id)
        if not project:
            return False
        from app.storage.durable import get_durable_storage
        root = Path(STORAGE_ROOT)
        storage = get_durable_storage(root)
        # Delete storage for all source audio artifacts owned by this project
        for artifact in self.db.query(Artifact).filter(
            Artifact.project_id == project_id,
            Artifact.type == ArtifactType.AUDIO_FILE.value,
        ).all():
            audio_prefix = str(Path(artifact.storage_path).parent)
            if storage.remote:
                storage.delete_prefix(audio_prefix)
            audio_dir = root / audio_prefix
            if audio_dir.exists():
                try:
                    shutil.rmtree(audio_dir)
                    logger.debug(f"Deleted audio storage: {audio_dir}")
                except OSError as e:
                    logger.warning(f"Could not delete audio dir {audio_dir}: {e}")
        # Delete storage for all jobs owned by this project
        for job in self.db.query(Job).filter(Job.project_id == project_id).all():
            if storage.remote:
                storage.delete_prefix(f"{JOBS_DIR}/{job.id}")
            job_dir = root / JOBS_DIR / str(job.id)
            if job_dir.exists():
                try:
                    shutil.rmtree(job_dir)
                    logger.debug(f"Deleted job storage: {job_dir}")
                except OSError as e:
                    logger.warning(f"Could not delete job dir {job_dir}: {e}")
        self.db.delete(project)
        self.db.commit()
        logger.debug(f"Deleted project: {project_id}")
        return True

    def get_tree(self, project_id: UUID) -> Optional[Dict[str, Any]]:
        """A saved snapshot, including an explicitly empty one, always wins."""
        project = self.get_project(project_id)
        if project is None:
            return None
        if project.tree_snapshot is not None:
            return project.tree_snapshot

        # A batch can be interrupted between uploading its tracks and the first
        # tree PUT. Reconstruct only the keyed imports, without writing on GET.
        sources = self.db.query(Artifact).filter_by(
            project_id=project_id, type=ArtifactType.AUDIO_FILE.value,
            parent_artifact_id=None, producing_job_id=None,
        ).order_by(Artifact.created_at, Artifact.id)
        original = None
        tracks = []
        for source in sources:
            metadata = source.artifact_metadata or {}
            extra = metadata.get("extra") or {}
            if extra.get("import_fingerprint"):
                original = source
            elif extra.get("track_fingerprint"):
                tracks.append(source)

        objects = {}
        if original is not None and tracks:
            for source in [original, *tracks]:
                metadata = source.artifact_metadata
                key = str(source.id)
                objects[key] = {
                    "id": key, "type": "audio", "parent_id": None,
                    "name": metadata["extra"]["filename"],
                    "created_at": source.created_at, "updated_at": source.created_at,
                    "metadata": {
                        "duration": metadata.get("duration_seconds"),
                        "sampleRate": metadata.get("sample_rate"),
                        "channels": metadata.get("channels"),
                        "format": metadata["extra"].get("original_format"),
                    },
                }
        return {"objects": objects, "root_id": None}

    def set_tree(self, project_id: UUID, tree: Dict[str, Any]) -> Optional[Project]:
        """Set object tree snapshot for a project. Returns updated project or None."""
        project = self.get_project(project_id)
        if not project:
            return None
        project.tree_snapshot = tree
        self.db.commit()
        self.db.refresh(project)
        logger.debug(f"Updated tree for project: {project_id}")
        return project
