"""The last log records of this process, kept in memory for the Logs page."""

import logging
from collections import deque
from datetime import UTC, datetime
from itertools import count


class LogBuffer(logging.Handler):
    # ponytail: memory only, so a restart clears it; the container log keeps the full history.
    def __init__(self, size: int = 1000):
        super().__init__()
        self._ids = count(1)
        self._entries: deque[dict] = deque(maxlen=size)

    def emit(self, record: logging.LogRecord) -> None:
        try:
            message = record.getMessage()
        except Exception:  # noqa: BLE001 - a malformed log call must never break its caller
            self.handleError(record)
            return
        self._entries.append(
            {
                "id": next(self._ids),
                "at": datetime.fromtimestamp(record.created, UTC),
                "level": record.levelname,
                "message": message,
            }
        )

    def since(self, after: int) -> list[dict]:
        with self.lock:
            return [entry for entry in self._entries if entry["id"] > after]


# One per process, like the logger it listens to: adding the same handler again is a no-op.
BUFFER = LogBuffer()
