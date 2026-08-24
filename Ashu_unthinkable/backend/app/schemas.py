import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

SummaryLength = Literal["short", "medium", "long"]
Source = Literal["pdf_text", "pdf_ocr", "image_ocr"]

# Document text keeps its line breaks and tabs; those carry structure.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# A filename keeps nothing: CR and LF in a name that later reaches a header
# (Content-Disposition, a log line) is response-splitting material.
_FILENAME_STRIP = re.compile(r"[\x00-\x1f\x7f]")


class HealthResponse(BaseModel):
    status: str
    model: str
    extraction: str
    # Whether an API key is present — not the key, and not whether it works.
    # Answers "did the deploy get its environment variable?" without an upload.
    configured: bool


class SummarizeRequest(BaseModel):
    """Text already extracted in the browser by pdf.js or tesseract.js.

    Every field here is attacker-controlled: the text comes from an arbitrary
    document and the rest comes from the client. `filename` is echoed back in
    the response, so it is stripped to a bare name of bounded length.
    """

    text: str = Field(max_length=1_000_000)
    filename: str = Field(default="document", max_length=255)
    source: Source = "pdf_text"
    pages: int = Field(default=0, ge=0, le=10_000)
    length: SummaryLength = "medium"

    @field_validator("text")
    @classmethod
    def strip_control_chars(cls, value: str) -> str:
        return _CONTROL_CHARS.sub(" ", value)

    @field_validator("filename")
    @classmethod
    def clean_filename(cls, value: str) -> str:
        # Drop any directory component a crafted client might send, then
        # reduce to a printable single-line name.
        name = value.replace("\\", "/").split("/")[-1]
        name = _FILENAME_STRIP.sub("", name).strip()
        return name[:120] or "document"


class SummarizeResponse(BaseModel):
    filename: str
    source: Source
    pages: int
    words: int
    chars: int
    elapsed_ms: int
    summary: str
    key_points: list[str]
    suggestions: list[str]
    preview: str
