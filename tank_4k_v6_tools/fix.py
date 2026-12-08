"""v5 -> v6 frame fixes: extend distant ridge, pin the sun during the shake, wrap barrel stars, re-lay the bar.
Usage: fix.py SRC_DIR DST_DIR [frame ...]   (run from the scratchpad dir so bar_extract/track import)"""
import math, os, sys
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont
import bar_extract, track

W, H = 3840, 2160
# scene displacement vs frame 0, measured by template matching (measure.py)
HILL_OFF = {8: (16, -10), 9: (-14, 12), 10: (11, 9), 11: (-7, -5), 12: (4, 5), 13: (-2, 3),
            **{i: (0, 1) for i in range(14, 28)}}
SUN_OFF = {8: (16, -10), 9: (-14, 12), 10: (10, 7), 11: (-7, -6), 12: (4, 4), 13: (-2, 2)}

# ---------------------------------------------------------------- hills
RIDGE_X0, SEAM_X1 = 3322, 3368      # old ridge was cut at x~3345; its blurred edge lives in this strip

def ridge_top(x):
    y = np.full(x.shape, 165.0)
    a = (x >= 3340) & (x < 3600)
    y[a] = 165 - 60 * (1 - np.cos(np.pi * (x[a] - 3340) / 260)) / 2
    b = x >= 3600
    y[b] = 105 + 70 * (1 - np.cos(np.pi * (x[b] - 3600) / 300)) / 2
    return y

def fix_hills(img, i):
    dx, dy = HILL_OFF.get(i, (0, 0))
    sky, hill, green = (img[y + dy, x + dx].astype(np.float32) for x, y in ((3200, 120), (3300, 200), (3600, 300)))
    d = hill - sky
    span = float(np.linalg.norm(green - sky))
    assert np.linalg.norm(d) > 5 and span > 40, (i, sky, hill, green)
    x0, y0, y1 = 3300, 60, 310
    roi = img[y0:y1, x0:W].astype(np.float32)
    xs = np.arange(x0, W, dtype=np.float32)[None, :] - dx          # scene coordinates
    ys = np.arange(y0, y1, dtype=np.float32)[:, None] - dy
    m = np.clip((ys - ridge_top(xs)) / 4 + 0.5, 0, 1) * (xs >= RIDGE_X0)
    sky_share = np.clip(1 - (np.linalg.norm(roi - sky, axis=2) - 12) / (span - 12), 0, 1)
    hill_share = np.clip((roi - sky) @ d / (d @ d), 0, 1)           # pixel may already be part-ridge
    out = roi + (m * sky_share * np.where(xs < SEAM_X1, 1 - hill_share, 1.0))[..., None] * d
    # seam strip: pixels are a sky/ridge mix, so pull them to the ridge colour found left of the cut on the same row
    c0, c1 = RIDGE_X0 + dx - x0, SEAM_X1 + dx - x0
    row_ridge = np.median(roi[:, c0 - 8:c0 - 2], axis=1)[:, None, :]
    above_green = ys < 224                                          # lower down the strip meets the green hill
    pull = (m[:, c0:c1] * np.clip(1.3 * sky_share[:, c0:c1], 0, 1) * above_green)[..., None]
    out[:, c0:c1] = np.where(above_green[..., None], roi[:, c0:c1] + pull * (row_ridge - roi[:, c0:c1]), out[:, c0:c1])
    img[y0:y1, x0:W] = np.clip(out, 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- sun
SUN_C, SUN_R, SUN_FEATHER = (1010, 200), 180, 20

def fix_sun(img, i):
    if i not in SUN_OFF:
        return
    dx, dy = SUN_OFF[i]
    x0, y0, x1, y1 = 740, 0, 1280, 470
    roi = img[y0:y1, x0:x1].astype(np.float32)
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    r = np.hypot(xx - SUN_C[0] - dx, yy - SUN_C[1] - dy)
    alpha = np.clip((SUN_R + SUN_FEATHER - r) / SUN_FEATHER, 0, 1)
    bg = roi.copy()
    inside = r < SUN_R + SUN_FEATHER + 4
    for row in range(roi.shape[0]):                                 # refill the old disc from the sky beside it
        cols = np.nonzero(inside[row])[0]
        if cols.size == 0:
            continue
        l, rgt = cols[0], cols[-1]
        left = np.median(roi[row, l - 6:l - 1], axis=0)
        right = np.median(roi[row, rgt + 2:rgt + 7], axis=0)
        t = np.linspace(0, 1, rgt - l + 1)[:, None]
        bg[row, l:rgt + 1] = left * (1 - t) + right * t
    shift = np.float32([[1, 0, -dx], [0, 1, -dy]])
    size = (roi.shape[1], roi.shape[0])
    sun = cv2.warpAffine(roi, shift, size, borderMode=cv2.BORDER_REPLICATE)
    a = cv2.warpAffine(alpha, shift, size)[..., None]
    img[y0:y1, x0:x1] = np.clip(sun * a + bg * (1 - a), 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- stars
STAR_R, STAR_EDGE, OLD_STAR_R, BOW, SS = 20.0, 2.5, 22.0, 0.45, 4
PROFILE_HALF = 34                    # px across the barrel covered by the erase profile

def barrel_section(img, p, u, n):
    """Offset of the barrel centre from p along n, and its radius (to the outline centre)."""
    vs = np.arange(-45, 46)
    ks = np.arange(40, 84, 4)
    pts = p[None, None, :] - ks[:, None, None] * u + vs[None, :, None] * n
    lum = img[np.rint(pts[..., 1]).astype(int), np.rint(pts[..., 0]).astype(int)].max(axis=2).astype(np.float32)
    prof = np.median(lum, axis=0)
    mid = 45
    inner = float(np.median(prof[mid - 4:mid + 5]))
    edges = []
    for step in (-1, 1):
        side = prof[mid::step][:46]
        thr = (inner + float(side.min())) / 2
        first = int(np.argmax(side < thr))
        assert side[first] < thr, 'barrel outline not found'
        edges.append(step * (first + int(np.argmin(side[first:first + 8]))))
    return (edges[0] + edges[1]) / 2, (edges[1] - edges[0]) / 2

def star_polygon(radius):
    """Flat 5-point star outline in decal coords (a along barrel, b around it), densified."""
    corners = [((radius if k % 2 == 0 else radius * 0.4) * math.cos(math.radians(-90 + 36 * k)),
                (radius if k % 2 == 0 else radius * 0.4) * math.sin(math.radians(-90 + 36 * k))) for k in range(10)]
    pts = []
    for k in range(10):
        (a0, b0), (a1, b1) = corners[k], corners[(k + 1) % 10]
        pts += [(a0 + (a1 - a0) * t / 8, b0 + (b1 - b0) * t / 8) for t in range(8)]
    return np.array(pts, np.float32)

def wrap(decal, radius):
    """Project a flat decal onto a cylinder seen side-on: squeezed toward the edges, bowed along the axis."""
    phi = np.clip(decal[:, 1] / radius, -1.45, 1.45)
    return np.stack([decal[:, 0] - BOW * radius * (1 - np.cos(phi)), radius * np.sin(phi)], axis=1)

def fix_stars(img, i, tpl):
    hits = sorted(track.find(i, tpl)[:3], key=lambda h: h[1])
    p = np.array([[h[1], h[2]] for h in hits], np.float32)
    gaps = np.linalg.norm(np.diff(p, axis=0), axis=1)
    assert min(h[0] for h in hits) > 0.5 and np.all(np.abs(gaps - 50) < 6), (i, hits)
    u = (p[2] - p[0]) / np.linalg.norm(p[2] - p[0])
    n = np.array([-u[1], u[0]], np.float32)
    centre_off, radius = barrel_section(img, p[0], u, n)
    assert 8 < radius < 30 and abs(centre_off) < 10, (i, centre_off, radius)

    x0, y0 = (p.min(axis=0) - 40).astype(int)
    x1, y1 = (p.max(axis=0) + 40).astype(int)
    roi = img[y0:y1, x0:x1].astype(np.float32)
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    dist = np.min([np.hypot(xx - q[0], yy - q[1]) for q in p], axis=0)
    fill_col = np.median(roi[dist < 5], axis=0)
    ring = roi[(dist > 13) & (dist < 21)]
    edge_col = ring[np.argsort(ring.max(axis=1))[-max(4, len(ring) // 50):]].mean(axis=0)

    # erase the old stars: repaint them with the barrel's own cross-section, taken just before and after the group
    def section(a_from):
        vs = np.arange(-PROFILE_HALF, PROFILE_HALF + 1)
        pts = p[0] + np.arange(a_from, a_from + 9)[:, None, None] * u + vs[None, :, None] * n
        return np.median(img[np.rint(pts[..., 1]).astype(int), np.rint(pts[..., 0]).astype(int)].astype(np.float32), axis=0)
    before, after = section(-36), section(128)
    a_pos = (xx - p[0][0]) * u[0] + (yy - p[0][1]) * u[1]
    v_idx = np.clip(np.rint((xx - p[0][0]) * n[0] + (yy - p[0][1]) * n[1]).astype(int) + PROFILE_HALF, 0, 2 * PROFILE_HALF)
    t = np.clip((a_pos + 32) / 164, 0, 1)[..., None]
    clean = before[v_idx] * (1 - t) + after[v_idx] * t
    old = np.zeros(roi.shape[:2], np.uint8)
    for q in p:
        flat = star_polygon(OLD_STAR_R)
        cv2.fillPoly(old, [np.rint(q + flat[:, :1] * u + flat[:, 1:] * n - (x0, y0)).astype(np.int32)], 255)
    erase = cv2.GaussianBlur(cv2.dilate(old, np.ones((3, 3), np.uint8)).astype(np.float32) / 255, (0, 0), 1.0)[..., None]
    roi = clean * erase + roi * (1 - erase)

    # redraw wrapped
    size = ((x1 - x0) * SS, (y1 - y0) * SS)
    for decal_r, col in ((STAR_R + STAR_EDGE, edge_col), (STAR_R, fill_col)):
        mask = np.zeros(size[::-1], np.uint8)
        for q in p + centre_off * n:
            w = wrap(star_polygon(decal_r), radius - 2)
            world = q + w[:, :1] * u + w[:, 1:] * n
            cv2.fillPoly(mask, [np.rint((world - (x0, y0)) * SS + (SS - 1) / 2).astype(np.int32)], 255)
        a = cv2.resize(mask, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255
        roi = col * a + roi * (1 - a)
    img[y0:y1, x0:x1] = np.clip(roi, 0, 255).astype(np.uint8)
    return centre_off, radius

# ---------------------------------------------------------------- bar
FONT = '/usr/share/fonts/truetype/ubuntu/Ubuntu[wdth,wght].ttf'
FONT_PX, STROKE_PX, TEXT_SS = 124, 6.5, 2
MARGIN, GAP_GROUP, GAP_LABEL = 60, 150, 70      # px: page edge, between groups, icon to its text

def text_metrics(text, tracking, font):
    xs, x = [], 0.0
    for ch in text:
        xs.append(x)
        x += font.getlength(ch) + tracking * TEXT_SS
    return xs, x - tracking * TEXT_SS

def render_text(text, tracking, font):
    """White text with dark outline, premultiplied BGRA float at 1x, cropped to its ink."""
    stroke = round(STROKE_PX * TEXT_SS)
    xs, width = text_metrics(text, tracking, font)
    im = Image.new('RGBA', (int(width) + 4 * stroke, FONT_PX * TEXT_SS * 2), (25, 25, 25, 0))
    dr = ImageDraw.Draw(im)
    for fill, sw in (((25, 25, 25, 255), stroke), ((255, 255, 255, 255), 0)):   # all outlines, then all fills
        for ch, x in zip(text, xs):
            dr.text((x + 2 * stroke, FONT_PX * TEXT_SS // 2), ch, font=font, fill=fill, stroke_width=sw, stroke_fill=fill)
    arr = np.asarray(im).astype(np.float32)
    arr = arr[:, :, [2, 1, 0, 3]]
    arr[..., :3] *= arr[..., 3:] / 255
    arr = cv2.resize(arr, None, fx=1 / TEXT_SS, fy=1 / TEXT_SS, interpolation=cv2.INTER_AREA)
    ys, xs_ = np.nonzero(arr[..., 3] > 2)
    return arr[ys.min():ys.max() + 1, xs_.min():xs_.max() + 1]

def build_bar():
    """Returns (old overlay mask, new overlay premultiplied BGRA) for rows BAR_Y0..H."""
    fg, alpha = bar_extract.extract()
    wot, ranzar, label, bomb1, url, bomb2 = bar_extract.groups(alpha)
    def sprite(g, height=None):
        x0, x1, y0, y1 = g
        s = np.dstack([fg[y0:y1, x0:x1] * alpha[y0:y1, x0:x1, None], alpha[y0:y1, x0:x1] * 255])
        if height:
            s = cv2.resize(s, (round((x1 - x0) * height / (y1 - y0)), height), interpolation=cv2.INTER_AREA)
        return s
    icon_h = bomb1[3] - bomb1[2]
    icon_cy = (bomb1[2] + bomb1[3]) / 2
    font = ImageFont.truetype(FONT, FONT_PX * TEXT_SS)
    font.set_variation_by_name(b'Bold')
    icons = [sprite(wot, icon_h), sprite(ranzar, icon_h), sprite(bomb1), sprite(bomb2)]
    fixed = sum(s.shape[1] for s in icons) + 2 * MARGIN + 2 * GAP_GROUP + 3 * GAP_LABEL
    texts = ('RanZar', 'https://twitch.tv/doctor_nix')
    natural = sum(render_text(t, 0, font).shape[1] for t in texts)
    tracking = (W - fixed - natural) / sum(len(t) - 1 for t in texts)
    assert tracking > 0, tracking
    t1, t2 = (render_text(t, tracking, font) for t in texts)
    layer = np.zeros((H - bar_extract.BAR_Y0, W, 4), np.float32)
    x = MARGIN
    def put(s, top, gap):
        nonlocal x
        top = int(round(top))
        layer[top:top + s.shape[0], round(x):round(x) + s.shape[1]] = s
        x += s.shape[1] + gap
    centred = lambda s: icon_cy - s.shape[0] / 2
    put(icons[0], centred(icons[0]), GAP_GROUP)
    label_gap = (GAP_LABEL + GAP_GROUP) / 2      # 'RanZar' sits midway between its logo and the bomber icon
    put(icons[1], centred(icons[1]), label_gap)
    put(t1, label[2], label_gap)
    put(icons[2], bomb1[2], GAP_LABEL)
    put(t2, url[2], GAP_LABEL)
    put(icons[3], bomb2[2], 0)
    print(f'bar: tracking {tracking:.1f}px, content ends at x={x:.0f} of {W - MARGIN}')
    old = cv2.dilate((alpha > 0).astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    return old, layer

def fix_bar(img, bar):
    old, layer = bar
    y0 = bar_extract.BAR_Y0
    bg = np.broadcast_to(bar_extract.bar_bg(img), (H - y0, W, 3))
    roi = img[y0:].astype(np.float32)
    roi[old] = bg[old]
    a = layer[..., 3:] / 255
    img[y0:] = np.clip(layer[..., :3] + roi * (1 - a), 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- main
def main(src, dst, frames):
    track.SRC = bar_extract.SRC = src
    os.makedirs(dst, exist_ok=True)
    tpl = cv2.imread(f'{src}/000.png')[1123 - track.HALF:1123 + track.HALF, 1730 - track.HALF:1730 + track.HALF, 1].copy()
    bar = build_bar()
    for i in frames:
        img = cv2.imread(f'{src}/{i:03d}.png')
        assert img is not None and img.shape == (H, W, 3), i
        fix_hills(img, i)
        fix_sun(img, i)
        off, rad = fix_stars(img, i, tpl)
        fix_bar(img, bar)
        assert cv2.imwrite(f'{dst}/{i:03d}.png', img), i
        print(f'{i:03d} barrel centre {off:+.1f} radius {rad:.1f}', flush=True)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], [int(a) for a in sys.argv[3:]] or range(60))
