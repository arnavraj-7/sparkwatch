"""SQLAlchemy engine and session factory."""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import DATABASE_URL

_is_sqlite = DATABASE_URL.startswith("sqlite")

engine = create_engine(
    DATABASE_URL,
    # SQLite normally refuses use from more than one thread; FastAPI runs requests on several threads
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    pool_pre_ping=True,  # test a pooled connection before using it, so a dropped connection is replaced
)

if _is_sqlite:
    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(conn, _record):
        """Run on every new SQLite connection to switch on two settings SQLite leaves off by default."""
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")  # make SQLite enforce foreign keys and ON DELETE rules
        cur.execute("PRAGMA journal_mode=WAL")  # lets readers keep working while another connection writes
        cur.close()

# Factory for database sessions. expire_on_commit=False keeps objects readable after a commit.
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    """Parent class for every table in models.py; it collects their definitions."""
    pass


def get_db():
    """FastAPI dependency: open one session for a request and always close it afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    """Create any tables that do not exist yet. Existing tables and data are left alone."""
    from . import models  # noqa: F401  (register tables)
    Base.metadata.create_all(engine)
