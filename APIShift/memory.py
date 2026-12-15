import json
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple


class JsonMemoryStore:
    """Small dependency-free persistent memory backend.

    The store uses JSON Lines so writes are append-only and resilient enough for
    local CLI/server use. It persists canonical conversation messages and summary
    snapshots; vector indexes remain optional/runtime-only.
    """

    def __init__(self, path: str):
        self.path = Path(path).expanduser()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.touch(exist_ok=True)

    def append_message(self, message: Dict[str, str]) -> None:
        self._append({"type": "message", "message": message})

    def append_summary(self, summary: str, summarized_count: Optional[int] = None) -> None:
        """Persist a summary snapshot.

        `summarized_count` is how many of the stored messages, counted from the
        start of the file, the summary already covers. Reloading uses it so
        those messages are not summarized a second time.
        """
        record: Dict[str, object] = {"type": "summary", "summary": summary}
        if summarized_count is not None:
            record["summarized_count"] = int(summarized_count)
        self._append(record)

    def load_messages(self) -> List[Dict[str, str]]:
        messages: List[Dict[str, str]] = []
        for record in self._iter_records():
            if record.get("type") == "message" and isinstance(record.get("message"), dict):
                message = record["message"]
                if "role" in message and "content" in message:
                    messages.append({"role": str(message["role"]), "content": str(message["content"])})
        return messages

    def load_summary(self) -> str:
        return self.load_summary_state()[0]

    def load_summary_state(self) -> Tuple[str, Optional[int]]:
        """Return the latest summary and how many stored messages it covers.

        The count is None for files written before it was recorded.
        """
        summary = ""
        summarized_count: Optional[int] = None
        for record in self._iter_records():
            if record.get("type") == "summary":
                summary = str(record.get("summary", ""))
                raw_count = record.get("summarized_count")
                summarized_count = raw_count if isinstance(raw_count, int) and raw_count >= 0 else None
        return summary, summarized_count

    def clear(self) -> None:
        self.path.write_text("", encoding="utf-8")

    def _append(self, record: Dict[str, object]) -> None:
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")

    def _iter_records(self) -> Iterable[Dict[str, object]]:
        with self.path.open("r", encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(record, dict):
                    yield record
