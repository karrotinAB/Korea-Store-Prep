from PIL import Image
import numpy as np, json, os
from scipy import ndimage
SRC = '/home/user/Korea-Store-Prep/img/home-scene.png'
OUT = '/home/user/Korea-Store-Prep/img/home'
os.makedirs(OUT, exist_ok=True)
im = np.array(Image.open(SRC).convert('RGB')).astype(int)
H, W, _ = im.shape
FLOOR = 597
nw = im.min(2) < 246
rowc = im[:, 20, :].copy()
flo = np.abs(im - rowc[:, None, :]).sum(2) > 40
nw[FLOOR:] = flo[FLOOR:]
# 노란 빛: (760,300)에서 이어진 연노랑
pale = (im[..., 0] > 238) & (im[..., 1] > 212) & (im[..., 2] > 80) & (im[..., 2] < 225) & (im[..., 0] - im[..., 2] > 25)
lab, _ = ndimage.label(pale)
beam = lab == lab[300, 760]
BEAM_C = np.array([255, 243, 129])
spans = {y: (749 - 0.4375 * (y - 240), 786) for y in range(238, FLOOR)}

# name: (x0,y0,x1,y1, ymax_cut)
SPR = {
    'rabbit': (36, 395, 202, 645),
    'dog':    (193, 358, 374, 536),
    'chick':  (405, 248, 502, 343),
    'frog':   (383, 495, 482, 645),
    'star':   (420, 430, 482, 488),
    'shark':  (515, 395, 690, 645),
    'cute':   (588, 352, 672, 408),
    'alien':  (682, 465, 762, 645),
    'duck':   (830, 340, 1022, 645),
    'notes':  (868, 256, 950, 358),
    'sign':   (1058, 276, 1152, 645),
    'bear':   (1190, 338, 1374, 645),
}
base = im.copy().astype(np.uint8)
meta = {}
taken = np.zeros((H, W), bool)
ORDER = ['star', 'cute', 'notes', 'chick', 'dog', 'rabbit', 'frog', 'shark', 'alien', 'duck', 'sign', 'bear']
for name in ORDER:
    x0, y0, x1, y1 = SPR[name]
    sub = nw[y0:y1, x0:x1] & ~beam[y0:y1, x0:x1] & ~taken[y0:y1, x0:x1]
    # 테두리에 닿은 다른 덩어리는 빼지 않음(작은 조각은 버림)
    l2, n2 = ndimage.label(sub)
    sizes = ndimage.sum(sub, l2, range(1, n2 + 1))
    objs = ndimage.find_objects(l2)
    big = max(sizes)
    def ok(i, s):
        sl = objs[i]; edge = sl[0].start == 0 or sl[1].start == 0 or sl[0].stop == y1 - y0 or sl[1].stop == x1 - x0
        return s > 25 and (not edge or s > 0.2 * big)
    keep = np.isin(l2, [i + 1 for i, s in enumerate(sizes) if ok(i, s)])
    m = ndimage.binary_fill_holes(keep)
    # 안쪽 흰 부분 중 바탕과 이어진 큰 흰 칸은 fill_holes가 안 채움 → 그대로 투명
    md = ndimage.binary_dilation(m, iterations=1)
    taken[y0:y1, x0:x1] |= md
    rgba = np.zeros((y1 - y0, x1 - x0, 4), np.uint8)
    rgba[..., :3] = im[y0:y1, x0:x1]
    a = np.where(m, 255, 0).astype(np.uint8)
    # 가장자리 1칸: 밝기에 따라 반투명(흰 테두리 줄이기)
    edge = md & ~m
    lum = im[y0:y1, x0:x1].min(2)
    a[edge] = np.clip((255 - lum[edge]) * 255 // 60, 0, 255).astype(np.uint8)
    rgba[..., 3] = a
    Image.fromarray(rgba).save(f'{OUT}/{name}.png', optimize=True)
    # 바탕에서 지우기 (빛 안이면 빛 색)
    dd = ndimage.binary_dilation(m, iterations=2)
    ys, xs = np.where(dd)
    for yy, xx in zip(ys + y0, xs + x0):
        sp = spans.get(yy)
        base[yy, xx] = BEAM_C if sp and sp[0] - 0.5 <= xx <= sp[1] + 0.5 else (rowc[yy] if yy >= FLOOR else 255)
    meta[name] = {'l': x0 / W * 100, 't': y0 / H * 100, 'w': (x1 - x0) / W * 100}
Image.fromarray(base).save(f'{OUT}/base.png', optimize=True)
json.dump(meta, open('/tmp/claude-0/s/682295768080/scratchpad/meta.json', 'w'), indent=1)
print(json.dumps({k: [round(v, 3) for v in d.values()] for k, d in meta.items()}))
