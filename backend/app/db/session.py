"""
Database session management.

This module handles database connection and session creation.
"""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session

from app.db.config import get_database_url

DATABASE_URL = get_database_url()

engine_kwargs = {"echo": False}
if DATABASE_URL.startswith("sqlite"):
    engine_kwargs["connect_args"] = {"check_same_thread": False}

# Create database engine
# echo=False means SQL queries won't be logged (set to True for debugging)
engine = create_engine(DATABASE_URL, **engine_kwargs)

# Create session factory
# autocommit=False: Changes must be explicitly committed
# autoflush=False: Changes aren't automatically flushed to DB
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


def get_db():
    """
    Dependency for getting database session.
    
    This is a FastAPI dependency that provides a database session
    for each request. The session is automatically closed after the
    request completes.
    
    Yields:
        Session: SQLAlchemy database session
        
    Example:
        ```python
        def my_endpoint(db: Session = Depends(get_db)):
            # Use db session here
            pass
        ```
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
