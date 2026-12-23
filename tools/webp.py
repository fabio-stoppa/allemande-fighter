"""Saving the game's big images (sheet, art): lossy WebP at quality 95 with exact alpha.

The alpha must stay exact: the game and the Node tools measure the body, the reach and the feet from it.
Anything not ending in .webp is saved as a lossless PNG (the masters kept outside the repo).
"""
from PIL import Image

QUALITY = 95


def save(img: Image.Image, path: str) -> None:
    if str(path).lower().endswith('.webp'):
        img.save(path, quality=QUALITY, alpha_quality=100, method=6)
    else:
        img.save(path, optimize=True)


def half(img: Image.Image) -> Image.Image:
    """The -sd copy: exactly half (tests/content.test.ts checks it; hudFace, eyes and feet get halved)."""
    return img.resize((img.width // 2, img.height // 2), Image.LANCZOS)
