"""デモ用の「夕暮れの湖」を描き、無音の動画と表紙を作る。

素材ファイルは使わない。Python 3.10 以上、Pillow（WebP 対応）と
FFmpeg（libx264 対応）を用意し、プロジェクトのルートで実行する。

    python3 scripts/make-demo-video.py --preview
    python3 scripts/make-demo-video.py

プレビューの出力先は test-results。通常のアプリのビルドには実行不要。
"""

import argparse
import base64
import hashlib
import io
import math
import os
import random
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT = 432, 768
SHORE = 394
SUN_X, SUN_Y = 265, 288
FPS, SECONDS = 24, 5
COVER_SECOND = 2

# 固定部分を大きく描いてから縮小すると、木の枝や山の稜線の輪郭が滑らかになる。
SCALE = 3


def polygon(draw, points, color):
    draw.polygon([(x * SCALE, y * SCALE) for x, y in points], fill=color)


def mix(start, end, amount):
    return tuple(round(a + (b - a) * amount) for a, b in zip(start, end))


def gradient(stops, height):
    image = Image.new('RGB', (WIDTH, height))
    draw = ImageDraw.Draw(image)
    for (y1, first), (y2, last) in zip(stops, stops[1:]):
        for y in range(y1, y2):
            color = mix(first, last, (y - y1) / (y2 - y1))
            draw.line((0, y, WIDTH, y), color)
    return image


def draw_sky(rng):
    sky = gradient([
        (0, (43, 54, 104)), (95, (122, 100, 154)), (188, (233, 132, 151)),
        (275, (255, 155, 105)), (345, (255, 204, 126)), (SHORE, (255, 225, 165)),
    ], SHORE)

    # 夕日の近くで空の赤みがほどけ、白に近い金色になる。
    pixels = sky.load()
    for y in range(SHORE):
        for x in range(WIDTH):
            distance = math.hypot(x - SUN_X, y - SUN_Y)
            glow = .75 * math.exp(-(distance / 120) ** 2) + .25 * math.exp(-(distance / 50) ** 2)
            pixels[x, y] = mix(pixels[x, y], (255, 250, 162), glow)

    # 細い雲を重ねる。雲の下端だけが日を受けて明るく見える。
    sky = sky.resize((WIDTH * SCALE, SHORE * SCALE))
    draw = ImageDraw.Draw(sky, 'RGBA')
    for x, y, length, thickness in [
        (41, 103, 148, 20), (420, 159, 180, 17), (14, 210, 210, 22),
        (390, 245, 86, 7), (349, 305, 124, 3),
    ]:
        for _ in range(85):
            offset = rng.uniform(-.96, .96)
            width = rng.uniform(.04, .35) * length * (1 - abs(offset))
            bottom = y + thickness * (.28 * offset + rng.uniform(-1, .15) * (1 - abs(offset)))
            cx = x + offset * length
            height = thickness * rng.uniform(.02, .36)
            color = (255, 196, 142, 88) if bottom > y - thickness * .15 else (255, 142, 142, 39)
            polygon(draw, [(cx - width, bottom), (cx, bottom - height),
                           (cx + width, bottom), (cx, bottom + height * .3)], color)
    sky = sky.filter(ImageFilter.GaussianBlur(SCALE * 1.15))
    radius = 29
    ImageDraw.Draw(sky).ellipse(((SUN_X - radius) * SCALE, (SUN_Y - radius) * SCALE,
                                (SUN_X + radius) * SCALE, (SUN_Y + radius) * SCALE), fill='#fffde5')
    return sky


def pine(draw, rng, x, base, height, color):
    """各枝を少しずつ左右にずらし、枝先の長さと垂れ方を変える。"""
    top = base - height
    trunk = height * .012
    lean = height * rng.uniform(-.06, .06)
    polygon(draw, [(x - trunk, base), (x + lean, top), (x + trunk, base)], color)

    for side in (-1, 1):
        for i in range(1, 40):
            depth = (i + rng.uniform(-.28, .28)) / 48
            cx = x + lean * (1 - depth)
            cy = top + depth * height
            reach = side * height * (.014 + depth * .21) * rng.uniform(.52, 1.12)
            drop = abs(reach) * rng.uniform(.14, .69)
            polygon(draw, [(cx - side * trunk * depth, cy - trunk),
                           (cx + reach, cy + drop), (cx, cy + trunk)], color)
            for j in range(1, 25):
                along = j / 25
                tx, ty = cx + reach * along, cy + drop * along
                size = (1 - along * .65) * abs(reach) * rng.uniform(.1, .38)
                end = tx + side * size * rng.uniform(.3, 1.2)
                polygon(draw, [(tx - side * size * .22, ty - size * .23),
                               (end, ty + size * rng.uniform(-.4, 1.1)),
                               (tx, ty + size * .2)], color)


def mountains(sky, rng):
    draw = ImageDraw.Draw(sky)
    ridges = [
        ('#c97d82', [297, 279, 312, 283, 316, 303, 327, 342, 330, 288, 305, 281, 274]),
        ('#a0607e', [269, 285, 293, 318, 339, 321, 337, 363, 342, 327, 306, 316, 292]),
        ('#704e76', [285, 304, 329, 338, 348, 361, 356, 375, 366, 351, 335, 312, 308]),
        ('#464169', [329, 326, 349, 357, 369, 382, 388, 380, 372, 374, 351, 339, 339]),
        ('#293454', [351, 361, 368, 378, 391, 388, 394, 407, 401, 389, 383, 371, 359]),
    ]
    for layer, (color, peaks) in enumerate(ridges):
        edge = []
        for x in range(WIDTH):
            i, fraction = divmod(x, 36)
            y = peaks[i] + (peaks[i + 1] - peaks[i]) * fraction / 36
            y += 2 * math.sin(x * .17 + layer) + 1.1 * math.sin(x * .41) + rng.uniform(-1, 1)
            edge.append((x, y))
            if layer >= 3:
                tree = rng.uniform(2, 5 if layer == 3 else 12)
                polygon(draw, [(x - 1.7, y + 2), (x, y - tree), (x + 1.7, y + 2)], color)
        polygon(draw, [(0, SHORE), *edge, (WIDTH, SHORE)], color)

    # 両岸の針葉樹は水際に近づくほど低くする。
    for x in range(0, 90, 3):
        height = rng.uniform(.55, 1.15) * (94 - x)
        pine(draw, rng, x, SHORE, height, '#1e2a46')
        pine(draw, rng, WIDTH - x, SHORE, height * .88, '#222b49')
    return sky.resize((WIDTH, SHORE), Image.Resampling.LANCZOS)


def foreground(rng):
    image = Image.new('RGBA', (WIDTH * SCALE, HEIGHT * SCALE))
    draw = ImageDraw.Draw(image)
    for x, base, height in [(7, 714, 607), (64, 691, 377), (97, 709, 218),
                             (397, 718, 244), (438, 729, 402)]:
        pine(draw, rng, x, base, height, '#111d36')

    shore = [(0, 601), (45, 633), (79, 638), (111, 688), (148, 693), (195, 722),
             (240, 748), (330, 721), (383, 677), (432, 660)]
    polygon(draw, [(0, HEIGHT), *shore, (WIDTH, HEIGHT)], '#101a30')
    for (left, y1), (right, y2) in zip(shore, shore[1:]):
        for x in range(left, right):
            y = y1 + (y2 - y1) * (x - left) / (right - left)
            blade = rng.uniform(1, 23)
            polygon(draw, [(x - 2, y + 1), (x + rng.uniform(-10, 10), y - blade),
                           (x + 1, y + 1)], '#101a30')
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def ripple_map(angle):
    """遠景は細かく、手前ほど波の間隔と反射のずれを大きくする。"""
    mesh = []
    for y in range(HEIGHT - SHORE):
        depth = y / (HEIGHT - SHORE)
        phase = 119 * math.log(1 + y / 78) - 2 * angle
        height = .4 + 9 * depth
        step = 18
        offset = 0
        for x in range(0, WIDTH + step, step):
            wave = math.sin(phase + x * .04) + .5 * math.sin(phase * 2 - x * .066 + angle)
            shifted = max(0, y + height * wave + 3 * math.sin(1.7 * y + angle))
            if x:
                quad = (x - step, offset, x - step, offset + 1, x, shifted + 1, x, shifted)
                mesh.append(((x - step, y, x, y + 1), quad))
            offset = shifted
    return mesh


def frame(landscape, trees, glints, index):
    angle = math.tau * index / (FPS * SECONDS)
    reflection = ImageOps.flip(landscape)
    water = reflection.transform((WIDTH, HEIGHT - SHORE), Image.Transform.MESH, ripple_map(angle),
                                 Image.Resampling.BILINEAR, fillcolor='#483d70')
    tint = gradient([(0, (230, 121, 116)), (116, (215, 96, 120)), (280, (89, 64, 124)),
                     (HEIGHT - SHORE, (36, 41, 89))], HEIGHT - SHORE)
    water = Image.blend(water, tint, .38)
    draw = ImageDraw.Draw(water, 'RGBA')
    for x, y, size, phase, speed in glints:
        light = .5 + .5 * math.cos(phase + angle * speed)
        half = size * (.1 + light)
        opacity = round(230 * light ** 2 * min(1, (308 - y) / 140))
        draw.line((x - half, y, x + half, y), (255, 244, 172, opacity))

    result = Image.new('RGB', (WIDTH, HEIGHT))
    result.paste(landscape)
    result.paste(water, (0, SHORE))
    result.paste(trees, mask=trees)
    return result


def encode(render, folder):
    ffmpeg = shutil.which('ffmpeg') or shutil.which('ffmpeg.exe')
    if not ffmpeg:
        raise SystemExit('FFmpeg が見つかりません。')

    # WSL から Windows 版 FFmpeg を使うときだけファイル名を変換する。
    movie = folder / 'instagram-demo.mp4'
    path = str(movie)
    if os.name == 'posix' and ffmpeg.endswith('.exe'):
        path = subprocess.check_output(['wslpath', '-w', path], text=True).strip()

    command = [ffmpeg, '-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'rgb24',
               '-video_size', f'{WIDTH}x{HEIGHT}', '-framerate', str(FPS), '-i', 'pipe:0',
               '-an', '-c:v', 'libx264', '-crf', '22', '-preset', 'slow', '-pix_fmt', 'yuv420p',
               '-movflags', '+faststart', path]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
        for index in range(FPS * SECONDS):
            process.stdin.write(render(index).tobytes())
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, command)

    # 圧縮後の動画から静止画を取り出し、表紙と再生位置を一致させる。
    png = subprocess.check_output([
        ffmpeg, '-loglevel', 'error', '-ss', str(COVER_SECOND), '-i', path, '-frames:v', '1',
        '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
    ])
    cover = io.BytesIO()
    Image.open(io.BytesIO(png)).save(cover, 'WEBP', quality=86, method=6)
    data = base64.b64encode(cover.getvalue()).decode('ascii')
    script = folder / 'demo-cover.ts'
    script.write_text(
        '// scripts/make-demo-video.py で描いた夕暮れの湖。動画の2秒地点を表紙に使用。\n'
        f'// MP4 SHA-256: {hashlib.sha256(movie.read_bytes()).hexdigest()}\n'
        f"export const demoCover = '{data}';\n", encoding='utf-8', newline='\n',
    )

    movie.replace(ROOT / 'public' / movie.name)
    script.replace(ROOT / 'src' / 'ui' / script.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true', help='静止画だけを試しに描く')
    args = parser.parse_args()

    # 毎回同じ風景になるよう、乱数の種を固定する。
    rng = random.Random(20261215)
    landscape = mountains(draw_sky(rng), rng)
    trees = foreground(rng)
    glints = []
    for _ in range(1450):
        depth = rng.random() ** 1.6
        x = rng.gauss(SUN_X, 8 + 36 * depth)
        y = round(3 + 304 * depth)
        glints.append((x, y, rng.uniform(1, 3 + 10 * depth), rng.random() * math.tau, rng.randint(1, 4)))

    def render(index):
        return frame(landscape, trees, glints, index)

    output = ROOT / 'test-results'
    output.mkdir(exist_ok=True)
    if args.preview:
        render(FPS * COVER_SECOND).save(output / 'truefav-sunset-preview.png')
    else:
        with TemporaryDirectory(dir=output) as folder:
            encode(render, Path(folder))


if __name__ == '__main__':
    main()
