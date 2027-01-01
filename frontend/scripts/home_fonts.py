"""重新生成首页和工作台共用的中文字体子集 GT Hei（可变字重 400–900）。

改了界面文字后重新运行（在放着 repo 的目录里）：

    uv run --no-project --with brotli --with fonttools python repo/frontend/scripts/home_fonts.py C:/Windows/Fonts/NotoSansSC-VF.ttf

收进来的字：src 里除测试和注释以外出现过的所有字、Ant Design 中文语言包，加上内置样例跑出来的报告用字。
用户自己导入的内容可能有子集以外的字，会逐字回退到系统字体，不会缺字。
原字体 Noto Sans SC 是 SIL OFL 1.1 许可。需要 fonttools 和 brotli。
"""
import re
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SRC = Path(__file__).resolve().parent.parent / 'src'
ANTD_LOCALE = SRC.parent / 'node_modules' / 'antd' / 'es' / 'locale' / 'zh_CN.js'
OUT = SRC / 'assets' / 'fonts' / 'gt-hei.woff2'

ASCII = ''.join(map(chr, range(0x20, 0x7F)))
PUNCTUATION = '·–—‘’“”…、。，：；？！（）「」《》【】％×'
# 样例报告由后端写出，前端源码里没有的字
SAMPLE_REPORT = '及呈换显欺此活涉添见诱较'


def ui_text(path: Path) -> str:
    text = re.sub(r'/\*.*?\*/', '', path.read_text(encoding='utf-8'), flags=re.S)
    return re.sub(r'(?m)(?<![:\'"])//.*$', '', text)


def main(source: str) -> None:
    chars = set(ASCII + PUNCTUATION + SAMPLE_REPORT)
    for path in [*SRC.rglob('*.ts'), *SRC.rglob('*.tsx'), ANTD_LOCALE]:
        if '.test.' not in path.name:
            chars |= set(ui_text(path))
    chars = {c for c in chars if c >= ' '}

    font = TTFont(source)
    options = Options(layout_features=['kern', 'tnum', 'locl', 'ccmp'], name_IDs=[0, 1, 2, 5, 13, 14], hinting=False)
    subsetter = Subsetter(options)
    subsetter.populate(text=''.join(sorted(chars)))
    subsetter.subset(font)
    font = instantiateVariableFont(font, {'wght': (400, 900)})
    font.flavor = 'woff2'
    OUT.parent.mkdir(exist_ok=True)
    font.save(OUT)

    sys.stdout.reconfigure(encoding='utf-8')
    missing = ''.join(sorted(chars - set(map(chr, font.getBestCmap()))))
    print(OUT.name, len(chars), 'characters', round(OUT.stat().st_size / 1024), 'KB', f'(not in the source font: {missing})' if missing else '')


main(sys.argv[1])
