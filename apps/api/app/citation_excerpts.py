import re


# Require a word break after Western punctuation so decimal numbers and times
# inside a cue don't look like clause boundaries.
BOUNDARY = re.compile(r"""[.!?,:;…]+["'»”’)]*(?=\s|$)|[。！？、，：；]+[」』】]*""")
LEADING_PUNCTUATION = re.compile(r"[.!?,:;…。！？、，：；]")


def citation_excerpt(citation: dict, segments: list[dict], language: str) -> str:
    text = citation["text"]
    # Normalized subtitle IDs are one-based positions in the original track.
    index = citation["id"] - 1
    if not 0 <= index < len(segments) or segments[index]["id"] != citation["id"]:
        return text

    before = ""
    if index > 0:
        previous = segments[index - 1]["text"]
        start = None
        for boundary in BOUNDARY.finditer(previous):
            start = boundary.end()
        if start is not None:
            before = previous[start:].strip()

    after = ""
    if index + 1 < len(segments) and not any(
        boundary.end() == len(text) for boundary in BOUNDARY.finditer(text)
    ):
        following = segments[index + 1]["text"]
        boundary = BOUNDARY.search(following)
        if boundary:
            after = following[:boundary.end()]

    separator = "" if re.split(r"[-_]", language, maxsplit=1)[0] in {"ja", "zh", "yue"} else " "
    if before:
        text = before + separator + text
    if after:
        text += ("" if LEADING_PUNCTUATION.match(after) else separator) + after
    return text
