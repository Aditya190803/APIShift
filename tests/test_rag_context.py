from typing import List

from APIShift import Conversation


class FakeEmbeddings:
    def __init__(self, texts: List[str]):
        self.texts = texts

    def astype(self, _dtype):
        return self


class FakeEncoder:
    def encode(self, texts: List[str]) -> FakeEmbeddings:
        return FakeEmbeddings(list(texts))


class FakeIndex:
    """Returns the most recently added items first, like a recency-biased search."""

    def __init__(self):
        self.items: List[str] = []

    def add(self, embeddings: FakeEmbeddings):
        self.items.extend(embeddings.texts)

    def search(self, _embedding, k: int):
        newest_first = list(reversed(range(len(self.items))))
        return None, [newest_first[:k]]


class RecordingProvider:
    name = "RecordingProvider"
    api_keys = ["key"]

    def __init__(self):
        self.calls = []

    def generate_response(self, messages, **kwargs):
        self.calls.append(messages)
        return f"answer {len(self.calls)}"

    def generate_stream(self, messages, **kwargs):
        self.calls.append(messages)
        yield f"answer {len(self.calls)}"


def _conversation_with_fake_rag(provider):
    conversation = Conversation([provider], enable_rag=False, rag_top_k=1)
    conversation.model = FakeEncoder()
    conversation.faiss_index = FakeIndex()
    return conversation


def _remembered_context(messages) -> str:
    system = messages[0]["content"] if messages and messages[0]["role"] == "system" else ""
    marker = "Relevant remembered context:\n"
    return system.split(marker, 1)[1] if marker in system else ""


def test_retrieval_does_not_return_the_message_being_sent():
    provider = RecordingProvider()
    conversation = _conversation_with_fake_rag(provider)

    conversation.send_message("first question")
    conversation.send_message("second question")

    remembered = _remembered_context(provider.calls[-1])
    assert "second question" not in remembered
    assert "answer 1" in remembered


def test_streaming_retrieval_does_not_return_the_message_being_sent():
    provider = RecordingProvider()
    conversation = _conversation_with_fake_rag(provider)

    list(conversation.send_message_stream("first question"))
    list(conversation.send_message_stream("second question"))

    remembered = _remembered_context(provider.calls[-1])
    assert "second question" not in remembered
    assert "answer 1" in remembered


def test_new_message_is_still_indexed_for_later_turns():
    provider = RecordingProvider()
    conversation = _conversation_with_fake_rag(provider)

    conversation.send_message("remember the launch date")

    assert "remember the launch date" in conversation.faiss_data
