"""Every database migration must be reversible: deploy.sh takes the database back when a release is rolled back.

Runs Alembic in a subprocess against its own throwaway SQLite file, so the database of the other tests is untouched.
"""

import ast
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VERSIONS = ROOT / "database" / "migrations" / "versions"


def _alembic(db_url: str, *args: str) -> str:
    env = {**os.environ, "TM_DATABASE_URL": db_url}
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "database/alembic.ini", *args],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return result.stdout + result.stderr


def test_every_migration_has_a_real_downgrade():
    for path in sorted(VERSIONS.glob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        funcs = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)}
        assert "downgrade" in funcs, f"{path.name} has no downgrade()"
        body = [n for n in funcs["downgrade"].body if not isinstance(n, ast.Expr)]  # ignore a docstring
        assert body and not all(isinstance(n, ast.Pass) for n in body), (
            f"{path.name}: downgrade() does nothing"
        )


def test_upgrade_downgrade_upgrade_round_trip(tmp_path):
    url = f"sqlite:///{(tmp_path / 'migrations.db').as_posix()}"
    _alembic(url, "upgrade", "head")
    assert "(head)" in _alembic(url, "current")
    _alembic(url, "downgrade", "base")
    assert "(head)" not in _alembic(url, "current")
    _alembic(url, "upgrade", "head")
    assert "(head)" in _alembic(url, "current")
