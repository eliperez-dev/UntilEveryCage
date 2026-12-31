"""Read the evidence for one country from the consolidated register."""

import re
from pathlib import Path


REGISTER = Path(__file__).resolve().parents[2] / "docs" / "source-discovery.md"


def country_evidence(code: str) -> str:
    text = REGISTER.read_text(encoding="utf-8")
    sections = re.split(r"(?m)^## ([A-Z]{2})\s*$", text)
    matches = [
        content for heading, content in zip(sections[1::2], sections[2::2])
        if heading == code.upper()
    ]
    if len(matches) != 1:
        raise AssertionError(f"Expected one evidence section for {code}; found {len(matches)}")
    return matches[0]
