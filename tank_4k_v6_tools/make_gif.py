"""Pack the v6 frames into a GIF encoded like v5: 256 colours per frame, no dither, 20 ms, looping."""
import sys
import numpy as np
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
frames = [Image.open(f'{src}/{i:03d}.png').convert('RGB').quantize(256, dither=Image.Dither.NONE) for i in range(60)]
frames[0].save(dst, save_all=True, append_images=frames[1:], duration=20, loop=0, disposal=1, optimize=False)
g = Image.open(dst)
assert g.n_frames == 60 and g.size == (3840, 2160) and g.info['duration'] == 20 and g.info.get('loop') == 0
for k in (0, 15, 45):
    g.seek(k)
    d = np.abs(np.asarray(g.convert('RGB')).astype(int) - np.asarray(Image.open(f'{src}/{k:03d}.png').convert('RGB')).astype(int))
    print(f'frame {k}: mean abs error vs PNG {d.mean():.2f}, max {d.max()}')
