# Higgsfield photos -> game textures: tileable colour maps and normal maps from their luminance.
import sys, numpy as np
from PIL import Image, ImageFilter
SRC, OUT = '/home/user/hf', '/home/user/blend/tex'
def load(n, size):
    im = Image.open(f'{SRC}/{n}.png').convert('RGB').resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255
def seamless(a, frac=0.12):
    # cross-fade each edge band with the opposite side so the tile wraps without a seam
    h, w, _ = a.shape; b = int(w * frac)
    out = a.copy()
    for axis in (0, 1):
        n = out.shape[axis]
        t = np.linspace(0, 1, b)[:, None, None] if axis == 0 else np.linspace(0, 1, b)[None, :, None]
        lo = np.take(out, range(b), axis=axis); hi = np.take(out, range(n - b, n), axis=axis)
        mix = hi * (1 - t) + lo * t  # what the low edge should be to continue the high edge
        sl = [slice(None)] * 3; sl[axis] = slice(0, b)
        out[tuple(sl)] = lo * t + (hi * (1 - t) * 0.5 + lo * (1 - t) * 0.5) * (1 - t) / np.maximum(1 - t, 1e-6) * 0 + lo * (1 - t) if False else lo * (0.5 + 0.5 * t) + hi * (0.5 - 0.5 * t)
        sl[axis] = slice(n - b, n)
        out[tuple(sl)] = hi * (1 - 0.5 * t) + lo * (0.5 * t)
    return out
def normal(a, strength, blur=0):
    lum = a @ np.array([0.299, 0.587, 0.114], np.float32)
    if blur:
        lum = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur))).astype(np.float32) / 255
    dx = (np.roll(lum, -1, 1) - np.roll(lum, 1, 1)) * strength
    dy = (np.roll(lum, -1, 0) - np.roll(lum, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(lum)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5
def save(a, name, q=86):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{name}.jpg', quality=q, optimize=True)
J = [('snow', 1024, 6.0, 1), ('rock', 1024, 5.0, 0), ('nylon', 512, 3.0, 0), ('bark', 512, 5.0, 0), ('iron', 512, 6.0, 1), ('street', 1024, 4.0, 1), ('wood', 512, 4.0, 0)]
for name, size, st, bl in J:
    a = seamless(load(name, size))
    save(a, name)
    save(normal(a, st, bl), name + '_n', 90)
    # 2x2 tiling preview to check the seams
    Image.fromarray((np.clip(np.tile(a, (2, 2, 1)), 0, 1) * 255).astype(np.uint8)).resize((512, 512)).save(f'/tmp/tile_{name}.jpg')
print('ok')
