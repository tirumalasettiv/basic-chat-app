"""Basic chat backend: the whole server in one file.

Run it:
    pip install -r requirements.txt
    cp .env.example .env          # then paste your ANTHROPIC_API_KEY
    fastapi dev main.py           # serves http://localhost:8000

Key idea: the LLM remembers nothing between calls. "Memory" is just the
`messages` list below, which we append to and re-send in full every turn.
"""

from anthropic import Anthropic
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

load_dotenv()

# Claude Haiku 4.5 still accepts `temperature`; Claude 4.7+ models reject it.
MODEL = "claude-haiku-4-5"
CONTEXT_WINDOW = 200_000  # max tokens Haiku 4.5 can read in one request
MAX_TOKENS = 16_000  # max tokens in one reply
SYSTEM_PROMPT = "You are a friendly, concise assistant helping students learn."

client = Anthropic()  # reads ANTHROPIC_API_KEY from the environment

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://localhost:\d+",  # the Next.js dev server, any port
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Conversation state (in memory, one shared chat) -----------------------
messages: list[dict] = []  # what the model sees: [{"role": ..., "content": ...}]
turns: list[dict] = []  # one snapshot per turn, for the Context Window view


class ChatRequest(BaseModel):
    message: str
    temperature: float = Field(0.7, ge=0, le=1)  # 0 = predictable, 1 = creative


@app.post("/chat")
def chat(req: ChatRequest):
    # 1. Full history + the new user message = everything the model will see.
    outgoing = messages + [{"role": "user", "content": req.message}]

    # 2. Call the model. SDK 1.x has no `temperature=` argument any more,
    #    so we pass it as a raw request field through `extra_body`.
    response = client.messages.create(
        model=MODEL,
        max_tokens=MAX_TOKENS,
        system=SYSTEM_PROMPT,
        messages=outgoing,
        extra_body={"temperature": req.temperature},
    )
    reply = "".join(block.text for block in response.content if block.type == "text")

    # 3. Append both sides so the next turn carries this exchange as context.
    #    (Done after the call, so a failed call never leaves a half-turn behind.)
    messages.append({"role": "user", "content": req.message})
    messages.append({"role": "assistant", "content": reply})

    # 4. Record what this turn cost, for the Context Window view.
    turn = {
        "turn": len(turns) + 1,
        "temperature": req.temperature,
        "messages_sent": outgoing,
        "reply": reply,
        "input_tokens": response.usage.input_tokens,
        "output_tokens": response.usage.output_tokens,
        "pct_of_window": round(100 * response.usage.input_tokens / CONTEXT_WINDOW, 3),
    }
    turns.append(turn)
    return {"reply": reply, "turn": turn}


@app.get("/context")
def context():
    return {
        "model": MODEL,
        "system": SYSTEM_PROMPT,
        "context_window": CONTEXT_WINDOW,
        "turns": turns,
    }


@app.post("/reset")
def reset():
    messages.clear()
    turns.clear()
    return {"ok": True}
