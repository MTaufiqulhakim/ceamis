# app/utils/llm_client.py
import asyncio
import os
from dotenv import load_dotenv
from google import genai
from google.genai import types
from groq import Groq

load_dotenv()

# ── Setup clients (guarded when keys absent in CI/test) ───
_gemini_key = os.getenv("GEMINI_API_KEY", "")
_groq_key = os.getenv("GROQ_API_KEY", "")
gemini_client = genai.Client(api_key=_gemini_key) if _gemini_key else None
groq_client = Groq(api_key=_groq_key) if _groq_key else None

MAX_TOKENS = int(os.getenv("MAX_OUTPUT_TOKENS", 4096))
TEMPERATURE = float(os.getenv("LLM_TEMPERATURE", 0.7))
MAX_HISTORY = int(os.getenv("MAX_HISTORY_MESSAGES", 10))
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")


async def call_gemini(system_prompt: str, messages: list) -> str:
    """Panggil Gemini 2.5 Flash API via google.genai SDK secara non-blocking."""
    if gemini_client is None:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    # Gemini multi-turn requires contents to start with a 'user' turn
    trimmed = list(messages)
    while len(trimmed) > 1 and trimmed[0].get("role") != "user":
        trimmed.pop(0)
    if trimmed and trimmed[0].get("role") != "user":
        trimmed = [{"role": "user", "content": trimmed[-1].get("content", "")}]

    contents = [
        types.Content(
            role="user" if msg["role"] == "user" else "model",
            parts=[types.Part(text=msg["content"])],
        )
        for msg in trimmed
    ]

    config = types.GenerateContentConfig(
        system_instruction=system_prompt or None,
        max_output_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
    )

    response = await asyncio.to_thread(
        gemini_client.models.generate_content,
        model=GEMINI_MODEL,
        contents=contents,
        config=config,
    )
    return response.text or ""


async def call_groq(system_prompt: str, messages: list) -> str:
    """Panggil Groq API (Llama 3.1) secara non-blocking."""
    if groq_client is None:
        raise RuntimeError("GROQ_API_KEY is not configured")

    formatted = []
    if system_prompt:
        formatted.append({"role": "system", "content": system_prompt})
    formatted += [{"role": m["role"], "content": m["content"]} for m in messages]

    response = await asyncio.to_thread(
        groq_client.chat.completions.create,
        model=GROQ_MODEL,
        messages=formatted,
        max_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
    )
    return response.choices[0].message.content or ""


async def call_llm(
    system_prompt: str,
    messages: list,
    raise_on_failure: bool = False,
) -> str:
    """
    Main entry point dengan fallback otomatis.
    Primary: Gemini | Fallback: Groq
    """
    primary = os.getenv("PRIMARY_LLM", "gemini").lower()
    recent = messages[-MAX_HISTORY:]

    try:
        if primary == "gemini":
            return await call_gemini(system_prompt, recent)
        return await call_groq(system_prompt, recent)
    except Exception as e:
        print(f"⚠️  Primary LLM ({primary}) gagal: {e}")
        print("    Fallback ke LLM alternatif...")

        try:
            if primary == "gemini":
                return await call_groq(system_prompt, recent)
            return await call_gemini(system_prompt, recent)
        except Exception as e2:
            print(f"❌ Fallback juga gagal: {e2}")
            if raise_on_failure:
                raise e2
            return (
                "Waduh, CAMI lagi ada gangguan teknis nih 😅 "
                "Coba tanya lagi dalam beberapa detik ya bestie!"
            )
