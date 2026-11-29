"""Build index.html from src/template.html + data/.

The prototype is one self-contained HTML file (no server or install needed),
so the word list and theme lists are injected into the template here.

Usage:  python tools/build.py
"""
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
template = (root / "src" / "template.html").read_text(encoding="utf-8")
words = (root / "data" / "words.txt").read_text(encoding="utf-8").split()
themes = json.loads((root / "data" / "themes.json").read_text(encoding="utf-8"))

# Every theme word must also be a valid dictionary word.
word_set = set(words)
for key, theme in themes.items():
    for tier in ("strong", "related", "rare"):
        missing = [w for w in theme[tier] if w not in word_set]
        if missing:
            print(f"warning: {key}.{tier} words not in words.txt: {missing}")

html = template.replace("__WORDS__", " ".join(sorted(word_set))).replace("__THEMES__", json.dumps(themes))
(root / "index.html").write_text(html, encoding="utf-8")
print(f"Built index.html ({len(html) // 1024} KB, {len(word_set)} words, {len(themes)} themes)")
