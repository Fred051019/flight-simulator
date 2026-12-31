"""產生遊戲用的音效與準星圖檔。只需要 numpy 與 Pillow：

    pip install numpy pillow
    python tools/media/generate.py

輸出：audio/ 內的雷達警告、爆炸、機砲、飛彈發射與命中音效，以及 ui/crosshair.png
全部由數學合成，亂數種子固定，重跑會得到相同的檔案。
"""
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
RATE = 44100
TAU = 2 * np.pi


def band(x, lo=0.0, hi=RATE, order=4):
    """以頻域濾波取出 lo～hi Hz；視為首尾相接，循環樣本不會有接縫"""
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    g = 1 / np.sqrt(1 + (f / hi) ** (2 * order))
    if lo > 0:
        g *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-6)) ** (2 * order))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def sweep(freq):
    """頻率隨時間變化的正弦波"""
    return np.sin(TAU * np.cumsum(freq) / RATE)


def save(name, data, peak=0.95):
    """data：(樣本,) 或 (樣本, 2)，寫成 16 位元 WAV"""
    data = data / np.abs(data).max() * peak
    out = ROOT / "audio" / name
    out.parent.mkdir(exist_ok=True)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1 if data.ndim == 1 else data.shape[1])
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((data * 32767).astype("<i2").tobytes())
    print(f"{out.relative_to(ROOT)}  {len(data) / RATE:.2f} 秒  {out.stat().st_size / 1024:.0f} KB")


def radar_lock():
    """雷達鎖定警告：每秒 16 次的高頻短鳴，兩個音高交替"""
    step, count = 1 / 16, 10
    n = int(RATE * step)
    t = np.arange(n) / RATE
    out = []
    for i in range(count):
        f = 2350 if i % 2 == 0 else 1850
        tone = np.sin(TAU * f * t) + 0.38 * np.sin(TAU * f * 3 * t) / 1.5 + 0.18 * np.sin(TAU * f * 2 * t)
        on = 0.040
        env = np.clip(t / 0.0015, 0, 1) * np.clip((on - t) / 0.003, 0, 1)
        out.append(np.tanh(tone * 1.5) * env)
    save("radar_lock.wav", band(np.concatenate(out), 500, 9000), 0.8)


def explosion():
    """爆炸：陡峭的衝擊波、下滑到 26 Hz 的重低音、滾動的轟鳴與零星碎裂聲"""
    rng = np.random.default_rng(7)
    n = int(RATE * 5.5)
    t = np.arange(n) / RATE
    shock = np.where(t < 0.018, 1 - 2 * t / 0.018, -np.exp(-(t - 0.018) / 0.006)) * np.clip(t / 0.0004, 0, 1)
    sub = sweep(26 + 78 * np.exp(-t * 9)) * np.exp(-t * 1.9) * np.clip(t / 0.004, 0, 1)
    sub2 = sweep(41 + 60 * np.exp(-t * 6)) * np.exp(-t * 3.2)
    roll = 0.65 + 0.35 * band(rng.standard_normal(n), 0, 5, 2) / 0.012          # 低頻起伏，像餘音在地面滾動
    roll = np.clip(roll, 0.1, 1.6)
    channels = []
    for _ in range(2):
        noise = rng.standard_normal(n)
        blast = band(noise, 30, 5200, 1) * np.exp(-t * 15)
        body = band(noise, 28, 420, 2) * 9 * np.exp(-t * 2.4) * np.clip(t / 0.02, 0, 1)
        rumble = band(rng.standard_normal(n), 22, 120, 2) * 9 * np.exp(-t * 0.95) * np.clip(t / 0.12, 0, 1) * roll
        crack = np.zeros(n)
        for at in 0.12 + rng.exponential(0.55, 46):
            i, m = int(at * RATE), int(RATE * 0.03)
            if i + m < n:
                crack[i:i + m] += rng.standard_normal(m) * np.exp(-np.arange(m) / (RATE * 0.004)) * rng.uniform(0.1, 0.5) * np.exp(-at * 0.9)
        channels.append(blast * 1.6 + body + rumble * 0.55 + band(crack, 700, 7000, 2) * 0.55)
    out = np.stack([np.tanh((c + shock * 2.2 + sub * 2.1 + sub2 * 0.8) * 0.75) for c in channels], axis=1)
    fade = np.clip((t[-1] - t) / 0.6, 0, 1) ** 1.5
    save("explosion.wav", out * fade[:, None])


def rounds(length, times, rng, n):
    """依時間表疊出每一發：爆裂的前緣、氣體衝出的噪音、低頻推力與機構聲；回傳左右聲道"""
    size = int(RATE * length)
    t = np.arange(size) / RATE
    out = np.zeros((n, 2))
    for at, gain in times:
        boom = sweep(64 + (170 + 40 * rng.random()) * np.exp(-t * 70)) * np.exp(-t * 30) * 1.25
        metal = np.sin(TAU * (1120 + 90 * rng.random()) * t) * np.exp(-t * 90) * 0.12
        crack = rng.standard_normal(size) * np.exp(-t * 260) * 1.7
        for ch in range(2):
            gas = np.convolve(rng.standard_normal(size), np.ones(12) / 12, "same") * np.exp(-t * 36) * 2.2
            np.add.at(out[:, ch], (int(at * RATE) + np.arange(size)) % n, gain * (0.85 + 0.3 * rng.random()) * (crack + boom + gas + metal) * np.clip(t / 0.0003, 0, 1))
    return out


def cannon():
    """機砲連發：每秒 60 發，剛好 1 秒，首尾相接可無縫循環；另有停火後的回音與砲管減速聲"""
    rng = np.random.default_rng(21)
    loop = rounds(0.12, [(i / 60, 1) for i in range(60)], rng, RATE)
    save("cannon.wav", np.stack([np.tanh(band(loop[:, c], 40, 12000, 2) * 0.75) for c in range(2)], axis=1), 0.92)

    n = int(RATE * 1.9)
    t = np.arange(n) / RATE
    last = rounds(0.12, [(0, 1), (0.02, 0.6)], rng, n) * 0.8
    whir = sweep(95 + 420 * np.exp(-t * 2.6)) * 0.10 + sweep(190 + 840 * np.exp(-t * 2.6)) * 0.05            # 旋轉砲管慢下來
    whir *= np.exp(-t * 2.8) * np.clip(t / 0.03, 0, 1)
    out = []
    for c in range(2):
        echo = band(rng.standard_normal(n), 45, 900, 2) * np.exp(-t * 3.6) * np.clip(t / 0.015, 0, 1) * 2.4
        out.append((np.tanh(last[:, c] + echo) + whir) * np.clip((t[-1] - t) / 0.3, 0, 1))
    save("cannon_tail.wav", np.stack(out, axis=1), 0.8)


def missile_launch():
    """飛彈離架：點火爆音、帶爆裂感的火箭咆哮，隨距離拉遠而變悶、音調下滑"""
    rng = np.random.default_rng(33)
    n = int(RATE * 3.6)
    t = np.arange(n) / RATE
    pop = rng.standard_normal(n) * np.exp(-t * 60) * 1.6 + sweep(48 + 130 * np.exp(-t * 20)) * np.exp(-t * 7) * 1.5
    near = np.exp(-t * 1.5)
    out = []
    for _ in range(2):
        white = rng.standard_normal(n)
        spike = np.maximum(band(rng.standard_normal(n), 60, 900, 1), 0) ** 3                               # 不對稱的壓力尖峰，聽起來像撕裂布料
        spike *= 1 / spike.max()
        roar = band(white, 90, 900, 2) * 3.0 + band(white, 900, 7500, 1) * 1.3 * np.exp(-t * 2.6) + band(white, 30, 160, 2) * 6 * np.exp(-t * 1.0)
        roar *= 0.7 + 2.4 * band(spike, 0, 2500, 1)
        out.append(roar * near * np.clip(t / 0.05, 0, 1))
    out = np.stack([np.tanh((o + pop) * 0.9) for o in out], axis=1)
    warp = np.clip((t + 0.16 * (1 - np.exp(-t * 1.6))) * RATE * 0.93, 0, n - 1)                          # 都卜勒：越飛越遠，音調漸低
    out = np.stack([np.interp(warp, np.arange(n), out[:, c]) for c in range(2)], axis=1)
    save("missile_launch.wav", out * (np.clip((t[-1] - t) / 0.9, 0, 1) ** 1.4)[:, None])


def air_explosion():
    """空中命中：尖銳的爆裂、短促低頻、撕裂的金屬與零件灑落，比地面爆炸俐落"""
    rng = np.random.default_rng(45)
    n = int(RATE * 3.4)
    t = np.arange(n) / RATE
    shock = np.where(t < 0.008, 1 - 2 * t / 0.008, -np.exp(-(t - 0.008) / 0.004)) * 2.6
    sub = sweep(34 + 120 * np.exp(-t * 14)) * np.exp(-t * 3.4) * 1.9
    out = []
    for _ in range(2):
        body = band(rng.standard_normal(n), 45, 700, 2) * 5 * np.exp(-t * 4.2) + band(rng.standard_normal(n), 500, 8000, 1) * 1.5 * np.exp(-t * 17)
        second = np.roll(body, int(0.17 * RATE)) * 0.45 * (t > 0.17)                                       # 油箱殉爆
        tail = band(rng.standard_normal(n), 30, 200, 2) * 3.4 * np.exp(-t * 1.5) * np.clip(t / 0.1, 0, 1)
        shards = np.zeros(n)
        for at in 0.05 + rng.exponential(0.32, 34):
            i, m = int(at * RATE), int(RATE * 0.14)
            if i + m < n:
                u = np.arange(m) / RATE
                f = rng.uniform(900, 4200)
                shards[i:i + m] += (np.sin(TAU * f * u) + 0.6 * np.sin(TAU * f * 1.57 * u)) * np.exp(-u * rng.uniform(35, 80)) * rng.uniform(0.04, 0.16) * np.exp(-at)
        out.append(np.tanh((shock + sub + body + second + tail) * 0.85) + shards)
    fade = np.clip((t[-1] - t) / 0.5, 0, 1)
    save("air_explosion.wav", np.stack(out, axis=1) * fade[:, None])


def hits():
    """砲彈命中靶機：小型爆裂加上不同的薄金屬板共鳴，三種輪流播放才不單調"""
    for k, base in enumerate((620, 790, 1010), 1):
        rng = np.random.default_rng(60 + k)
        n = int(RATE * 0.38)
        t = np.arange(n) / RATE
        plate = sum(g * np.sin(TAU * base * r * t + rng.uniform(0, 6)) * np.exp(-t * d) for r, g, d in ((1, 1, 24), (1.59, 0.7, 30), (2.41, 0.55, 38), (3.88, 0.4, 52), (5.2, 0.25, 70)))
        crack = rng.standard_normal(n) * np.exp(-t * 170) * 2.4
        punch = sweep(80 + 240 * np.exp(-t * 60)) * np.exp(-t * 26) * 1.5
        save(f"hit_{k}.wav", np.tanh((crack + punch + plate * 0.55) * np.clip(t / 0.0003, 0, 1)) * np.clip((t[-1] - t) / 0.05, 0, 1), 0.9)


def crosshair():
    """HUD 準星：高對比綠色，黑色細邊讓它在雪地與雲層前也看得清楚"""
    size, k = 256, 4
    s, c = size * k, size * k / 2
    mask = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(mask)
    u = s / 256
    ring = lambda r, w: d.ellipse([c - r * u, c - r * u, c + r * u, c + r * u], outline=255, width=round(w * u))
    line = lambda x0, y0, x1, y1, w: d.rectangle([c + min(x0, x1) * u - (w / 2 * u if x0 == x1 else 0), c + min(y0, y1) * u - (w / 2 * u if y0 == y1 else 0),
                                                 c + max(x0, x1) * u + (w / 2 * u if x0 == x1 else 0), c + max(y0, y1) * u + (w / 2 * u if y0 == y1 else 0)], fill=255)
    ring(74, 5)
    for sx, sy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
        line(sx * 22, sy * 22, sx * 58, sy * 58, 5)                               # 內側十字
        line(sx * 74, sy * 74, sx * 100, sy * 100, 7)                             # 圈外短線
    for a in np.deg2rad(np.arange(30, 360, 30)):
        if abs(np.sin(2 * a)) < 1e-6:
            continue
        d.line([c + np.cos(a) * 74 * u, c + np.sin(a) * 74 * u, c + np.cos(a) * 84 * u, c + np.sin(a) * 84 * u], fill=255, width=round(4 * u))
    d.ellipse([c - 5 * u, c - 5 * u, c + 5 * u, c + 5 * u], fill=255)
    small = lambda m: m.resize((size, size), Image.LANCZOS)
    edge = small(mask.filter(ImageFilter.MaxFilter(13)))
    glow = small(mask).filter(ImageFilter.GaussianBlur(5)).point(lambda v: int(v * 0.55))
    img = Image.new("RGBA", (size, size), (0, 255, 110, 0))
    img.putalpha(glow)
    img = Image.alpha_composite(img, Image.merge("RGBA", [Image.new("L", (size, size), v) for v in (0, 28, 10)] + [edge.point(lambda v: int(v * 0.8))]))
    img = Image.alpha_composite(img, Image.merge("RGBA", [Image.new("L", (size, size), v) for v in (57, 255, 136)] + [small(mask)]))
    out = ROOT / "ui" / "crosshair.png"
    out.parent.mkdir(exist_ok=True)
    img.save(out)
    print(f"{out.relative_to(ROOT)}  {size}×{size}")


if __name__ == "__main__":
    radar_lock()
    explosion()
    cannon()
    missile_launch()
    air_explosion()
    hits()
    crosshair()
