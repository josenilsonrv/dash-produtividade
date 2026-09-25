#!/usr/bin/env python
# 🧪 [INÍCIO: SCRIPT - GENERATE ICONS]
"""Gera os ícones do app (PWA) em `public/`.

Uso, na raiz do projeto:
    python scripts/generate-icons.py

Requer Pillow (`pip install pillow`). É um gerador de ASSETS: não é preciso rodar isto
para o app funcionar — só quando a marca mudar. A marca é desenhada com retângulos (sem
depender de fontes), para ficar idêntica ao `public/favicon.svg`.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent.parent / "public"

# Desenho da marca em um canvas de 512x512: três barras formando um "F".
BARS = [(170, 106, 58, 300), (170, 106, 172, 58), (170, 227, 128, 58)]
CANVAS = 512

TOP = (99, 102, 241)  # #6366f1 (indigo)
BOTTOM = (139, 92, 246)  # #8b5cf6 (violeta)


# 🚀 [INÍCIO: GENERATE-ICONS - VERTICAL GRADIENT]
def vertical_gradient(size: int) -> Image.Image:
    """Degradê vertical indigo -> violeta."""
    image = Image.new("RGBA", (size, size))
    pixels = image.load()
    for y in range(size):
        ratio = y / max(size - 1, 1)
        color = tuple(round(TOP[c] + (BOTTOM[c] - TOP[c]) * ratio) for c in range(3))
        for x in range(size):
            pixels[x, y] = (*color, 255)
    return image
# 🚀 [FIM: GENERATE-ICONS - VERTICAL GRADIENT]


# 🚀 [INÍCIO: GENERATE-ICONS - WITH ROUNDED CORNERS]
def with_rounded_corners(image: Image.Image, radius_ratio: float) -> Image.Image:
    """Cantos arredondados; fora do raio fica transparente."""
    size = image.size[0]
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, size - 1, size - 1), round(size * radius_ratio), fill=255
    )
    out = Image.new("RGBA", image.size, (0, 0, 0, 0))
    out.paste(image, (0, 0), mask)
    return out
# 🚀 [FIM: GENERATE-ICONS - WITH ROUNDED CORNERS]


# 🚀 [INÍCIO: GENERATE-ICONS - MARK LAYER]
def mark_layer(size: int, scale: float) -> Image.Image:
    """Camada com a marca (F) centralizada e branca."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    factor = (size / CANVAS) * scale
    center = size / 2

    for x, y, width, height in BARS:
        x0 = center + (x - CANVAS / 2) * factor
        y0 = center + (y - CANVAS / 2) * factor
        draw.rectangle((x0, y0, x0 + width * factor, y0 + height * factor), fill=(255, 255, 255, 255))
    return layer
# 🚀 [FIM: GENERATE-ICONS - MARK LAYER]


# 🚀 [INÍCIO: GENERATE-ICONS - MAIN]
def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)

    gradient = vertical_gradient(CANVAS)

    # Ícones comuns: cantos arredondados e fundo transparente fora deles.
    standard = Image.alpha_composite(
        with_rounded_corners(gradient, 0.22), mark_layer(CANVAS, 1.0)
    )
    standard.resize((192, 192), Image.LANCZOS).save(PUBLIC / "icon-192.png")
    standard.save(PUBLIC / "icon-512.png")

    # Maskable (Android): fundo sangrando até a borda, marca menor por causa da máscara.
    maskable = Image.alpha_composite(gradient, mark_layer(CANVAS, 0.78))
    maskable.save(PUBLIC / "icon-maskable-512.png")

    # iOS: precisa ser OPACO (transparência vira preto) e quadrado — o iOS arredonda.
    apple = Image.alpha_composite(gradient, mark_layer(CANVAS, 0.9))
    apple.resize((180, 180), Image.LANCZOS).save(PUBLIC / "apple-touch-icon.png")

    gerados = sorted(path.name for path in PUBLIC.glob("*.png"))
    print("Ícones gerados em public/: " + ", ".join(gerados))


if __name__ == "__main__":
    main()
# 🚀 [FIM: GENERATE-ICONS - MAIN]
# 🧪 [FIM: SCRIPT - GENERATE ICONS]
