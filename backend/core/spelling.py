"""把躲审查的写法还原成平常的写法：「➕薇」「跑.分」「进裙」「关zhu」「兼 职」。

规则只看还原后的字，引文要用原话，所以每个字都记着自己在原文的哪几个字上。
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable

Span = tuple[int, int]

_HAN = r"\u4e00-\u9fff"
# 繁体字 → 简体字，只收这类消息里常见的
_SIMPLIFIED = dict(
    "賺赚 錢钱 單单 羣群 體体 驗验 戶户 號号 開开 關关 註注 點点 讚赞 彈弹 載载 軟软 腳脚 賬账 帳账 銀银 "
    "貸贷 額额 實实 證证 購购 買买 賣卖 轉转 進进 聯联 繫系 係系 員员 師师 導导 帶带 資资 訊讯 費费 圓元 "
    "塊块 萬万 獎奖 獲获 領领 紅红 網网 鏈链 絡络 遊游 戲戏 幣币 盤盘 穩稳 貨货 機机 與与 內内 幫帮 沒没 "
    "這这 個个 們们 發发 財财 務务 業业 裡里 後后 會会 還还 來来 動动 試试 過过 說说 講讲 聽听 課课 場场 "
    "億亿 時时 間间 無无 問问 題题 請请 對对 應应 從从 職职 廣广 級级 漲涨 項项 邊边 虧亏 臺台 滿满 結结 給给 約约".split()
)
_EMOJI = {
    "➕": "加", "✚": "加", "🈲": "禁", "🈶": "有", "🈚": "无", "🆓": "免费", "🉐": "得", "🉑": "可",
    "㊙": "秘密", "🧧": "红包", "💰": "钱", "💵": "钱", "💴": "钱", "💳": "卡", "🐎": "码", "🐴": "码",
    "👗": "裙", "🐱": "猫", "🥚": "蛋", "✋": "手", "🤚": "手", "🐔": "机",
    "🐧": "qq", "🛰": "卫星", "✈": "飞机", "📱": "手机", "☎": "电话", "📞": "电话",
    "❗": "!", "❕": "!", "❓": "?", "❔": "?", "\ufe0f": "",
}  # fmt: skip
# 夹在汉字里的拼音：「关zhu」「yin行ka」。只收骗局里常拿来遮的字
_PINYIN = {
    "zhu": "注", "zan": "赞", "dian": "点", "dan": "单", "shua": "刷", "jian": "兼", "zhi": "职",
    "jie": "结", "ri": "日", "zhuan": "赚", "qian": "钱", "yong": "佣", "jin": "金", "fan": "返",
    "li": "利", "ben": "本", "wen": "稳", "pei": "赔", "qun": "群", "jia": "加", "wei": "微",
    "xin": "信", "si": "私", "liao": "聊", "yin": "银", "hang": "行", "ka": "卡", "hao": "号",
    "zhang": "账", "hu": "户", "ma": "码", "pao": "跑", "fen": "分", "dai": "贷", "kuan": "款",
    "tou": "投", "zi": "资", "gu": "股", "piao": "票", "bi": "币", "cai": "彩", "bo": "博",
    "du": "赌", "fang": "防", "feng": "封", "ruan": "软",
}  # fmt: skip
_SYLLABLE = "|".join(sorted(_PINYIN, key=len, reverse=True))
_SYLLABLE_RE = re.compile(_SYLLABLE)
# 单独出现的缩写
_SHORT = {
    "yhk": "银行卡", "sfz": "身份证", "zfb": "支付宝", "sjh": "手机号", "dy": "抖音", "xhs": "小红书",
    "ks": "快手", "jz": "兼职", "wx": "微信", "vx": "微信", "v信": "微信",
}  # fmt: skip
# 「队伍」「大陆」里的不是数字，所以连着两个以上，或者后面是钱，才换
_FORMAL_DIGITS = str.maketrans("壹贰叁肆伍陆柒捌玖拾佰仟", "一二三四五六七八九十百千")
_GAP = r"[ .·*/_~|^+-]{1,3}"


def _from_pinyin(text: str) -> str:
    return "".join(_PINYIN[syllable] for syllable in _SYLLABLE_RE.findall(text))


_FIXES: tuple[tuple[re.Pattern[str], str | Callable[[str], str]], ...] = (
    # 「跑.分」「兼 职」「彩 票 计 划」：有一边只剩一个字，是故意拆开的。
    # 「苹果/香蕉」「合规培训 帮忙转账」两边都是词，不动
    (
        re.compile(
            rf"(?<=(?<![{_HAN}])[{_HAN}]){_GAP}(?=[{_HAN}])|"
            rf"(?<=[{_HAN}]){_GAP}(?=[{_HAN}](?![{_HAN}]))"
        ),
        "",
    ),
    # 汉字和字母、数字之间的空格只是排版
    (re.compile(rf"(?<=[{_HAN}]) {{1,3}}(?=[a-z0-9¥])|(?<=[a-z0-9]) {{1,3}}(?=[{_HAN}])"), ""),
    (
        re.compile(
            rf"(?<=[{_HAN}])(?:{_SYLLABLE}){{1,4}}(?![a-z])|"
            rf"(?<![a-z0-9_])(?:{_SYLLABLE}){{1,4}}(?=[{_HAN}])"
        ),
        _from_pinyin,
    ),
    (
        re.compile(rf"(?<![a-z0-9_])(?:{'|'.join(_SHORT)})(?![a-z0-9_])"),
        _SHORT.__getitem__,
    ),
    (
        re.compile(r"[壹贰叁肆伍陆柒捌玖拾佰仟]{2,}|[壹贰叁肆伍陆柒捌玖拾佰仟](?=[元块万])"),
        lambda text: text.translate(_FORMAL_DIGITS),
    ),
    # 「加薇」「+v」「加我卫星」说的都是微信，「进裙」说的是群
    (re.compile(r"[薇威维徽](?=信)"), "微"),
    (re.compile(r"(?<![a-z0-9+])\+(?=[微薇威维我a-z])"), "加"),
    (
        re.compile(
            rf"(?<=[加留找我])(?:v|[微薇威维])(?=$|[^{_HAN}a-z]|[我聊进拉领详了咨发看说入]|[a-z]{{1,8}}[_\d*])|"
            r"(?<=[加留我])(?:卫星|绿泡泡)|(?<![a-z0-9])v(?= ?[:：])"
        ),
        "微信",
    ),
    # 「加扣二十块」「你的扣扣掉了」说的不是号
    (
        re.compile(
            r"(?<=[加留])(?:企鹅|q(?![a-z]))|(?:企鹅|扣扣)(?=[号群:：\d*])|"
            rf"(?<=[加留])扣扣?(?![{_HAN}\d])|(?:(?<=[收卖出租买])|(?<=[你您我]的))扣扣(?=$|[租借卖给发]|[^{_HAN}])"
        ),
        "qq",
    ),
    (re.compile(rf"(?<=[进加入拉建q])裙(?![子装摆])|(?<![{_HAN}])裙(?=[号主里])"), "群"),
    (re.compile(r"(?<=[赚挣])米(?![粉饭线面])"), "钱"),
    (re.compile(r"(?<=[刷做抢接放])d(?![a-z位盘])"), "单"),
    # 同音字、样子像的字：「刷丹」「兼值」「跑粉」「曰结」
    (re.compile(r"(?<=刷)[丹旦蛋]"), "单"),
    (re.compile(r"(?<=兼)[只直指之芝值](?!有|是|顾|营|班)"), "职"),
    (re.compile(r"(?<=跑)[粉份纷](?!丝|末)"), "分"),
    (re.compile(r"(?<=短)x(?![a-z])"), "信"),
    (re.compile(r"(?<!咔)咔(?![咔嚓哒擦嗒吱])"), "卡"),
    # 「三号马包揽前三」是赛马，「账号马老师在用」是马老师
    (re.compile(r"(?:(?<=[机证卡账话信q]号)|(?<=验证))马(?![上老总哥姐]|先生|女士|经理|主任|师傅)|(?<=号)马(?=包(?!揽)|段(?!位))"), "码"),
    (re.compile(r"曰(?=[结薪入赚])"), "日"),
)


class PlainText:
    """还原后的文字。text 给规则看；span 把里面的位置换回原文的位置。"""

    def __init__(self, source: str) -> None:
        pieces = [_plain_char(char) for char in source]
        self.text = "".join(pieces)
        # text 的第 i 个字来自原文的 [starts[i], ends[i])
        self._starts = [at for at, piece in enumerate(pieces) for _ in piece]
        self._ends = [at + 1 for at in self._starts]
        for pattern, fix in _FIXES:
            self._replace(pattern, fix)

    def _replace(self, pattern: re.Pattern[str], fix: str | Callable[[str], str]) -> None:
        text: list[str] = []
        starts: list[int] = []
        ends: list[int] = []
        done = 0
        for match in pattern.finditer(self.text):
            at, end = match.span()
            new = fix if isinstance(fix, str) else fix(match.group())
            text += [self.text[done:at], new]
            starts += [*self._starts[done:at], *[self._starts[at]] * len(new)]
            ends += [*self._ends[done:at], *[self._ends[end - 1]] * len(new)]
            done = end
        if done:
            self.text = "".join([*text, self.text[done:]])
            self._starts = starts + self._starts[done:]
            self._ends = ends + self._ends[done:]

    def span(self, start: int, end: int) -> Span:
        """text[start:end] 是原文的哪一段。"""
        return self._starts[start], self._ends[end - 1]


def _plain_char(char: str) -> str:
    if char.isascii():
        return char.lower()
    if "\u4e00" <= char <= "\u9fff":
        return _SIMPLIFIED.get(char, char)
    fixed = _EMOJI.get(char)
    # 全角字母、带圈数字等换成普通写法
    return unicodedata.normalize("NFKC", char).lower() if fixed is None else fixed
