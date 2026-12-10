"""Operator-only PostgreSQL schema baseline and one-time SQLite import."""

import argparse
from pathlib import Path
from urllib.parse import quote

from sqlalchemy import create_engine, func, inspect, select, text
from sqlalchemy.exc import SQLAlchemyError

import models
from config import Config, database_uri
from database import db

BASELINE = Path(__file__).resolve().parents[1] / "schema" / "postgresql-0001.sql"


def check_schema(connection):
    inspector = inspect(connection)
    for table in db.metadata.sorted_tables:
        if not inspector.has_table(table.name):
            raise RuntimeError("The PostgreSQL schema is missing tables. Apply the reviewed baseline first.")
        columns = {column["name"] for column in inspector.get_columns(table.name)}
        if not set(table.columns.keys()).issubset(columns):
            raise RuntimeError("The PostgreSQL schema needs a reviewed migration; no changes were made.")
        primary_key = inspector.get_pk_constraint(table.name)["constrained_columns"]
        foreign_keys = {
            (tuple(key["constrained_columns"]), key["referred_table"], tuple(key["referred_columns"]),
             key["options"].get("ondelete"))
            for key in inspector.get_foreign_keys(table.name)
        }
        expected_keys = {
            (tuple(key.column_keys), key.referred_table.name, tuple(column.column.name for column in key.elements),
             key.ondelete)
            for key in table.foreign_key_constraints
        }
        if primary_key != list(table.primary_key.columns.keys()) or not expected_keys.issubset(foreign_keys):
            raise RuntimeError("The PostgreSQL schema is missing expected keys; no changes were made.")


def initialize(connection):
    connection.execute(text("SELECT pg_advisory_xact_lock(497218131)"))
    existing = set(inspect(connection).get_table_names()) & set(db.metadata.tables)
    if existing:
        check_schema(connection)
        return
    for statement in BASELINE.read_text().split(";"):
        if statement.strip():
            connection.exec_driver_sql(statement)
    check_schema(connection)


def import_sqlite(connection, path):
    path = path.resolve(strict=True)
    check_schema(connection)
    for table in db.metadata.sorted_tables:
        connection.exec_driver_sql(f'LOCK TABLE "{table.name}" IN ACCESS EXCLUSIVE MODE')
    for table in db.metadata.sorted_tables:
        if connection.scalar(select(func.count()).select_from(table)):
            raise RuntimeError("Import requires an empty target. Existing PostgreSQL data was not changed.")

    source = create_engine(f"sqlite:///file:{quote(path.as_posix())}?mode=ro&uri=true")
    try:
        with source.connect() as original:
            original.exec_driver_sql("BEGIN")
            if original.exec_driver_sql("PRAGMA foreign_key_check").first():
                raise RuntimeError("SQLite has invalid relationships. Repair a copy before importing.")
            for table in db.metadata.sorted_tables:
                for batch in original.execute(select(table)).mappings().partitions(500):
                    connection.execute(table.insert(), [dict(row) for row in batch])
                source_count = original.scalar(select(func.count()).select_from(table))
                if source_count != connection.scalar(select(func.count()).select_from(table)):
                    raise RuntimeError("Import verification failed; all inserted rows were rolled back.")
                if source_count and table.c.id.type.python_type is int:
                    sequence = connection.scalar(text("SELECT pg_get_serial_sequence(:table, 'id')"), {"table": table.name})
                    if not sequence:
                        raise RuntimeError("The destination schema is missing an ID sequence.")
                    next_id = max(1, connection.scalar(select(func.max(table.c.id))) + 1)
                    connection.execute(text("SELECT setval(CAST(:sequence AS regclass), :next_id, false)"),
                                       {"sequence": sequence, "next_id": next_id})
    finally:
        source.dispose()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["initialize", "check", "import-sqlite"])
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    if (args.operation == "import-sqlite") != bool(args.source):
        parser.error("Supply --source only when importing a private SQLite backup.")
    uri = database_uri(Config.DATABASE_URL)
    if not uri.startswith("postgresql+psycopg://"):
        parser.exit(1, "Set DATABASE_URL to the target PostgreSQL connection URL.\n")
    try:
        engine = create_engine(uri, connect_args={"connect_timeout": 5})
        with engine.begin() as connection:
            if args.operation == "initialize":
                initialize(connection)
            elif args.operation == "check":
                check_schema(connection)
            else:
                import_sqlite(connection, args.source)
    except RuntimeError as error:
        parser.exit(1, f"{error}\n")
    except (SQLAlchemyError, OSError, ValueError):
        parser.exit(1, "Database command failed. Check connectivity, permissions, and schema compatibility.\n")
    print("PostgreSQL operation completed.")


if __name__ == "__main__":
    main()
