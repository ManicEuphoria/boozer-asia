# 中文字体子集化自托管：Noto Sans SC / Noto Serif SC 可变字体 -> 每个字重两片 woff2
#   site   站内实际用到的字（页面只下这一片）
#   common GB2312 标点 + 一级字里剩下的（新文章出现新字时浏览器才按 unicode-range 去下）
# 不用手动跑：scripts/hooks/pre-commit 在提交前用 --check 查新字，有就重新生成并加进这次提交。
#
# 用法：uv run --with fonttools --with brotli python scripts/cjk-fonts.py [--check]
#   源字体（Google Fonts 仓库的 NotoSansSC/NotoSerifSC[wght].ttf）缺了会自动下载到 ~/.cache/boozer-cjk-fonts
#   --check：站内用字都在 site 片里返回 0，有新字打印出来并返回 1
import copy
import re
import sys
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "themes/abex/static/fonts"
CSS = ROOT / "themes/abex/assets/css/cjk.css"
SCAN = ["content", "layouts", "data", "i18n", "hugo.toml", "themes/abex/layouts", "themes/abex/assets/js"]
TEXT = {".md", ".html", ".toml", ".yaml", ".yml", ".json", ".js"}
SRC = Path.home() / ".cache/boozer-cjk-fonts"
FACES = [  # 源文件, CSS 字族, 文件名前缀, 字重
    ("NotoSansSC.ttf", "Noto Sans SC", "noto-sans-sc", [400, 700, 900]),
    ("NotoSerifSC.ttf", "Noto Serif SC", "noto-serif-sc", [400, 600]),
]


def gb2312(rows):
    out = set()
    for hi in rows:
        for lo in range(0xA1, 0xFF):
            try:
                out.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    return out


def site_chars():
    files = []
    for p in SCAN:
        p = ROOT / p
        files += [p] if p.is_file() else [f for f in p.rglob("*") if f.is_file()]
    # 页面包里会混着图片、音视频，只读文本
    text = "".join(f.read_text(errors="ignore") for f in files if f.suffix in TEXT)
    # "…" 是 Hugo 截断摘要时加的，源文件里扫不到
    return {c for c in text if ord(c) > 0x7F} | {chr(c) for c in range(0x20, 0x7F)} | {"…"}


def ranges(cps):
    cps, out = sorted(cps), []
    for c in cps:
        if out and c == out[-1][1] + 1:
            out[-1][1] = c
        else:
            out.append([c, c])
    return ",".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)


def main(src):
    common = gb2312([0xA1, 0xA3]) | gb2312(range(0xB0, 0xD8))  # 全角标点、全角字母 + 一级汉字 3755
    site = site_chars()
    css = []
    for file, family, prefix, weights in FACES:
        var = TTFont(Path(src) / file)
        cmap = set(var.getBestCmap())
        slices = {"site": {ord(c) for c in site} & cmap}
        slices["common"] = {ord(c) for c in common} & cmap - slices["site"]
        # 先把可变字体裁到要用的字，再逐个字重实例化，省得每次都实例化整套 3 万字
        sub = subset.Subsetter(subset.Options())
        sub.populate(unicodes=slices["site"] | slices["common"])
        sub.subset(var)
        for w in weights:
            font = instancer.instantiateVariableFont(copy.deepcopy(var), {"wght": w})
            for name, cps in slices.items():
                opts = subset.Options()
                opts.flavor, opts.hinting = "woff2", False
                sub = subset.Subsetter(opts)
                sub.populate(unicodes=cps)
                part = copy.deepcopy(font)
                sub.subset(part)
                out = OUT / f"{prefix}-{w}-{name}.woff2"
                part.flavor = "woff2"
                part.save(out)
                print(f"{out.name}: {len(cps)} 字 {out.stat().st_size // 1024} KB")
                css.append(f'@font-face {{ font-family: "{family}"; font-weight: {w}; src: url(/fonts/{out.name}) format("woff2"); font-display: swap; unicode-range: {ranges(cps)}; }}')
    CSS.write_text("/* scripts/cjk-fonts.py 生成，勿手改 */\n" + "\n".join(css) + "\n")


def sources():
    SRC.mkdir(parents=True, exist_ok=True)
    for file, *_ in FACES:
        if not (SRC / file).exists():
            print(f"下载源字体 {file} …")
            urllib.request.urlretrieve(f"https://github.com/google/fonts/raw/main/ofl/{file[:-4].lower()}/{file[:-4]}%5Bwght%5D.ttf", SRC / file)
    return SRC


def check():
    # 只看字体里有的字：字体本身没有的（emoji 之类）重新生成也收不进来
    have = set(TTFont(sources() / FACES[0][0]).getBestCmap())
    covered = set()
    for part in re.search(r"-site\.woff2.*?unicode-range: ([^;]+);", CSS.read_text()).group(1).split(","):
        a, _, b = part.strip()[2:].partition("-")
        covered |= set(range(int(a, 16), int(b or a, 16) + 1))
    new = sorted(c for c in site_chars() if ord(c) in have and ord(c) not in covered)
    if new:
        print("cjk-fonts 新字：" + "".join(new))
    return 1 if new else 0


if __name__ == "__main__":
    sys.exit(check() if "--check" in sys.argv else main(sources()))
