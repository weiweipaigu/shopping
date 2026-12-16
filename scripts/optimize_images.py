"""Generate web-sized and thumbnail WebP derivatives; keep source files."""
from pathlib import Path
from io import BytesIO
import hashlib
import json
import os
import sys
from PIL import Image, ImageOps, ImageCms

ROOT = Path(__file__).resolve().parents[1]
PRODUCTS = ROOT / "products.json"
IMAGES = ROOT / "images"
DEST = IMAGES / "optimized"

def make_image(raw, max_edge, quality):
    with Image.open(BytesIO(raw)) as original:
        original.load()
        im = ImageOps.exif_transpose(original)
        alpha = "A" in im.getbands() or "transparency" in im.info
        # Convert embedded RGB profiles when possible; strip EXIF and metadata.
        icc = im.info.get("icc_profile")
        if icc:
            try:
                mask = im.convert("RGBA").getchannel("A") if alpha else None
                im = ImageCms.profileToProfile(im.convert("RGB"), ImageCms.ImageCmsProfile(BytesIO(icc)), ImageCms.createProfile("sRGB"), outputMode="RGB")
                if mask is not None:
                    im.putalpha(mask)
            except Exception:
                im = im.convert("RGBA" if alpha else "RGB")
        else:
            im = im.convert("RGBA" if alpha else "RGB")
        im.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        out = BytesIO()
        im.save(out, "WEBP", quality=quality, method=6)
        return out.getvalue(), im.size, original.size

def optimize(path):
    raw = path.read_bytes()
    source = path.relative_to(ROOT).as_posix()
    result = {}
    for field, edge, quality in (("imageOptimized", 1920, 87), ("imageThumb", 320, 82)):
        content, size, original_size = make_image(raw, edge, quality)
        # Keep a smaller already appropriately-sized original.
        if max(original_size) <= edge and len(raw) <= len(content):
            result[field] = source
            print(f"{source} | {field}: original {len(raw):,} B")
            continue
        digest = hashlib.sha256(content).hexdigest()[:24]
        output = DEST / f"{digest}-{edge}.webp"
        if not output.exists() or output.read_bytes() != content:
            output.write_bytes(content)
        result[field] = output.relative_to(ROOT).as_posix()
        print(f"{source} | {field}: {len(raw):,} -> {len(content):,} B | {size[0]}x{size[1]}")
    return result

def main():
    raw_json = PRODUCTS.read_text(encoding="utf-8")
    products = json.loads(raw_json)
    if not isinstance(products, list):
        raise ValueError("products.json must contain a list")
    DEST.mkdir(parents=True, exist_ok=True)
    changed = False
    memo = {}
    for product in products:
        if not isinstance(product, dict):
            continue
        source = product.get("image")
        if not isinstance(source, str) or not source.startswith("images/"):
            continue
        path = (ROOT / source).resolve()
        if not path.is_relative_to(IMAGES.resolve()) or path.is_relative_to(DEST.resolve()):
            raise ValueError(f"Invalid original image path: {source}")
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            print(f"Skipped unsupported format: {source}")
            continue
        if path not in memo:
            memo[path] = optimize(path)
        for field, value in memo[path].items():
            if product.get(field) != value:
                product[field] = value
                changed = True
    if changed:
        PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Source images and all other product fields retained.")

if __name__ == "__main__":
    main()
