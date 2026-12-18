"""Storage contract for durable artifacts and local execution directories."""
from abc import ABC, abstractmethod
from pathlib import Path


class Storage(ABC):
    remote: bool

    @abstractmethod
    def job_path(self, job_id: str) -> Path:
        """Return a local job directory."""

    @abstractmethod
    def materialize(self, key: str, target: Path) -> Path:
        """Copy a durable artifact to a private execution path."""
