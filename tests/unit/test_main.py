import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
import main  # noqa: E402


class FakeMessages:
    def __init__(self):
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        n = len(kwargs["messages"])
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text=f"reply {n}")],
            usage=SimpleNamespace(input_tokens=10 * n, output_tokens=5),
        )


@pytest.fixture
def fake():
    messages = FakeMessages()
    main.client = SimpleNamespace(messages=messages)
    main.messages.clear()
    main.turns.clear()
    return messages


def test_history_is_appended_and_resent_each_turn(fake):
    api = TestClient(main.app)

    api.post("/chat", json={"message": "My name is Sam", "temperature": 0.2})
    second = api.post("/chat", json={"message": "What is my name?", "temperature": 0.9}).json()

    assert fake.calls[1]["messages"] == [
        {"role": "user", "content": "My name is Sam"},
        {"role": "assistant", "content": "reply 1"},
        {"role": "user", "content": "What is my name?"},
    ]
    assert len(main.messages) == 4
    assert second["turn"]["turn"] == 2
    assert second["turn"]["input_tokens"] > api.get("/context").json()["turns"][0]["input_tokens"]


def test_temperature_is_sent_and_validated(fake):
    api = TestClient(main.app)

    api.post("/chat", json={"message": "hi", "temperature": 0.3})

    assert fake.calls[0]["extra_body"] == {"temperature": 0.3}
    assert api.post("/chat", json={"message": "hi", "temperature": 1.5}).status_code == 422


def test_reset_clears_the_conversation(fake):
    api = TestClient(main.app)
    api.post("/chat", json={"message": "hi"})

    api.post("/reset")

    assert main.messages == []
    assert api.get("/context").json()["turns"] == []
