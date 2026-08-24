"""Vercel serverless entrypoint.

The Python runtime auto-detects the module-level `app` ASGI callable. The
project root is prepended to `sys.path` so `backend.app` resolves regardless of
the working directory the runtime invokes this file from.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.app.main import app  # noqa: E402

__all__ = ["app"]
