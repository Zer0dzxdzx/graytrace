"""打码以后，用 4 个字母的代号区分不同的号：wx_****kfmt。

同一位访客、同一个号，代号相同，所以同一个账号出现在几条材料里能认出来。
代号用服务器密钥算出，没有密钥推不回原号；换一位访客，同一个号的代号也不同。
"""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import os
import re
import secrets
import tempfile
import unicodedata
from bisect import bisect_left, bisect_right
from collections import defaultdict
from collections.abc import Iterable, Iterator
from contextvars import ContextVar
from enum import StrEnum
from functools import lru_cache
from pathlib import Path

SECRET_ENV = "P2I_CODE_SECRET"
SECRET_PATH = Path(__file__).resolve().parents[2] / "data" / "cases" / ".code-secret"
# 手机号总共就那么多，密钥太短时可以一个个试出来
MIN_SECRET_LENGTH = 32


class CodeKind(StrEnum):
    ACCOUNT = "account"
    CONTACT = "contact"
    LINK = "link"
    CARD = "card"
    IDENTITY = "identity"


# 没有元音，拼不出词；也没有 l，免得和 1、I 看混
CODE_LETTERS = "bcdfghjkmnpqrstvwxz"
# 首字母按种类分开：电话和链接不会撞上同一个代号，打码以后也还看得出原来是哪种号
FIRST_LETTERS = {
    CodeKind.ACCOUNT: "bcdfghjk",
    CodeKind.CONTACT: "mnpqrs",
    CodeKind.LINK: "tvw",
    CodeKind.CARD: "x",
    CodeKind.IDENTITY: "z",
}
CODE_RE = re.compile(rf"(?<=\*\*\*\*)[{CODE_LETTERS}]{{4}}(?![A-Za-z0-9_*])")

# 写在正则的方括号里用：号码中间拿来隔开的符号，和当数字用的汉字
NUMBER_GAPS = r"\s·•—–_/~～\u200b-\u200d\ufeff-"
CHINESE_DIGITS = "零〇一二三四五六七八九幺壹贰叁肆伍陆柒捌玖"
_TO_DIGITS = str.maketrans(CHINESE_DIGITS, "001234567891123456789")

_APP = r"(?:wechat|weixin|telegram|wx|vx|v信|qq|tg)"
_LEADING_LABEL_RE = re.compile(r"[^\x21-\x7e]+[\s:]*(?=[\x21-\x7e])")
_BOT_COMMAND_RE = re.compile(r"/\w+@")
# 隔开了才是标签：「wx_lanlan」「QQ：lanlan」。wxyz123、tgirl88 是账号自己的开头，
# wxid_ 是微信默认账号的开头，都不能去掉。QQ 号全是数字，连着写也分得清
_HANDLE_LABEL_RE = re.compile(
    rf"{_APP}(?:号码?[\s:@_-]*|(?:id(?=[\s:]))?[\s:@_-]+)(?=[a-z0-9])|qq?(?=\d+$)", re.IGNORECASE
)
# 截图里的 https:// 常常少认一条斜杠，或者认成别的字母
_LINK_START_RE = re.compile(r"(?:[a-z]{1,10}://|https?:/*)", re.IGNORECASE)
_HOST_RE = re.compile(r"(?:[a-z0-9-]+\.)+[a-z]{2,}(?![a-z0-9@_-])", re.IGNORECASE)
# 「x.com/a点击领取」后半截是正文；「x.com/联系我们」紧跟着斜杠，是网址的一部分
_LINK_TAIL_RE = re.compile(r"(?<![/=\u4e00-\u9fff])[\u4e00-\u9fff].*", re.DOTALL)
_EMAIL_RE = re.compile(r"[^\s@]+@[\w-]+(?:\.[\w-]+)+")
_NUMBER_GAP_RE = re.compile(rf"[().{NUMBER_GAPS}]")
_COUNTRY_CODE_RE = re.compile(r"(?:\+|00)?86(?=1\d{10}$)")
_PHONE_RE = re.compile(r"1\d{10}|0\d{9,11}|[48]00\d{7}|\+\d{8,17}")
_IDENTITY_RE = re.compile(
    r"[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dX]"
)
_CARD_RE = re.compile(r"\d{16,19}")
_MOBILE_RE = re.compile(r"1\d{10}")
# 遮住的一段紧挨着这些，说明只遮住了一个号的半截
_CUT_BEFORE_RE = re.compile(r"[A-Za-z0-9_*]+\Z")
_LABEL_BEFORE_RE = re.compile(
    rf"(?:(?<![A-Za-z0-9_*])(?:{_APP}|v)|[\u4e00-\u9fff])_\Z", re.IGNORECASE
)
_CUT_AFTER_RE = re.compile(r"[.-]?[A-Za-z0-9_*]")


# ---------- 算代号 ----------


def code_for(value: str, key: bytes) -> str:
    return _code(_identify(value), key)


def _code(identity: tuple[CodeKind, str], key: bytes) -> str:
    kind, text = identity
    digest = hmac.new(key, f"{kind}\0{text}".encode(), hashlib.sha256).digest()
    number = int.from_bytes(digest)
    letters = []
    for alphabet in (FIRST_LETTERS[kind], CODE_LETTERS, CODE_LETTERS, CODE_LETTERS):
        number, at = divmod(number, len(alphabet))
        letters.append(alphabet[at])
    return "".join(letters)


def _identify(value: str) -> tuple[CodeKind, str]:
    """是哪种号，以及去掉写法差别以后的样子。"""
    text = unicodedata.normalize("NFKC", value).strip()
    if number := _identify_number(text):
        return number
    for label in (_LEADING_LABEL_RE, _BOT_COMMAND_RE):
        text = label.sub("", text, count=1) if label.match(text) else text
    if "://" in text or _LINK_START_RE.match(text) or _HOST_RE.match(text):
        return CodeKind.LINK, _plain_link(text)
    if _EMAIL_RE.fullmatch(text):
        return CodeKind.CONTACT, text.lower().lstrip(".+-")
    if label := _HANDLE_LABEL_RE.match(text):
        text = text[label.end() :]
    # 下划线也是账号的一部分，不能去掉：kelly_88_ 和 kelly_88 是两个人
    return _identify_number(text) or (CodeKind.ACCOUNT, text.lower().strip("@.-"))


def _plain_link(text: str) -> str:
    start = _LINK_START_RE.search(text)
    address = text[start.end() :] if start else text
    address = _LINK_TAIL_RE.sub("", address).rstrip("/.,;:!?#)]}>'\"")
    host = re.match(r"[^/?#]*", address).group()
    return host.lower().removeprefix("www.") + address[len(host) :]


def _identify_number(text: str) -> tuple[CodeKind, str] | None:
    """整段都是数字才算，中间隔开、用汉字写的也认。"""
    number = _NUMBER_GAP_RE.sub("", text).translate(_TO_DIGITS).upper()
    number = number[match.end() :] if (match := _COUNTRY_CODE_RE.match(number)) else number
    for kind, pattern in (
        (CodeKind.CONTACT, _PHONE_RE),
        (CodeKind.IDENTITY, _IDENTITY_RE),
        (CodeKind.CARD, _CARD_RE),
    ):
        if pattern.fullmatch(number):
            return kind, number
    return (CodeKind.ACCOUNT, number) if number.isdigit() else None


def whole_secret(before: str, secret: str, after: str) -> str:
    """遮住的这一段是哪个完整的号，代号就按它算。before 和 after 是紧挨着的前后文。

    只遮住半截时返回空字符串，不给代号：zhang****88 和 zhang****21 是两个人，
    只看前半截会当成一个。
    """
    number = _identify_number(unicodedata.normalize("NFKC", secret))
    # 手机号一定是 11 位，旁边连着别的字也认得完整
    if number and _MOBILE_RE.fullmatch(number[1]):
        return secret
    if "**" in secret or _CUT_AFTER_RE.match(after) or _goes_on_after_space(number, secret, after):
        return ""
    attached = _CUT_BEFORE_RE.search(before)
    if attached is None or _LABEL_BEFORE_RE.search(before):
        return secret
    # tgstar99 打码后露出 tg，整个才是账号
    is_app = re.fullmatch(rf"{_APP}|v|q", attached.group(), re.IGNORECASE)
    return attached.group() + secret if is_app else ""


def _goes_on_after_space(number: tuple[CodeKind, str] | None, secret: str, after: str) -> bool:
    """账号中间空了格，说不准到哪里为止：「zhang wei 66」「QQ 12345678 90」。"""
    if number:
        return number[0] == CodeKind.ACCOUNT and re.match(r"\s+\d", after) is not None
    if re.search(r"\s", secret):
        return True
    return secret.isascii() and secret.isalpha() and re.match(r"\s+[A-Za-z0-9]", after) is not None


class CodeBook:
    """一次分析里用的代号。

    四个字母总有碰巧一样的时候。两个不同的号撞了代号，后来的那个不给代号，只留星号：
    宁可认不出来，也不能把两个人认成一个。
    """

    def __init__(self, key: bytes) -> None:
        self._key = key
        self._taken: dict[str, tuple[CodeKind, str]] = {}

    def __call__(self, value: str) -> str:
        identity = _identify(value)
        code = _code(identity, self._key)
        return code if self._taken.setdefault(code, identity) == identity else ""


# ---------- 读带代号的文字 ----------


def code_in(value: str) -> str | None:
    match = CODE_RE.search(value)
    return match.group() if match else None


def gap_after(code: str, following: str) -> str:
    """代号后面紧跟着字母数字时要空一格，不然看不出代号到哪里为止。"""
    return " " if code and re.match(r"[A-Za-z0-9_*]", following) else ""


def kind_of(code: str) -> CodeKind:
    return next(kind for kind, letters in FIRST_LETTERS.items() if code[0] in letters)


_APP_NAMES = {
    "tg": re.compile(r"tg|telegram|电报|飞机", re.IGNORECASE),
    "qq": re.compile(r"q|扣", re.IGNORECASE),
    "wx": re.compile(r"v|wx|wechat|weixin|[微薇威]|绿泡泡", re.IGNORECASE),
}


def same_number_keys(values: Iterable[str]) -> dict[str, str]:
    """每种写法对应一个键，键相同就是同一个号：「微信 ****kfmt」「wx_****kfmt」「****kfmt」。

    wx_ 和 tg_ 后面代号一样的不算同一个：送来时就打过码的，尾巴可能碰巧一样。
    """
    found = {value: (code, _app_of(value)) for value in values if (code := code_in(value))}
    apps: dict[str, set[str]] = defaultdict(set)
    for code, app in found.values():
        apps[code] |= {app} - {""}

    def key(value: str) -> str:
        if value not in found:
            return value
        code, app = found[value]
        # 没写是哪个应用的，只有一种可能时才并过去
        only = next(iter(apps[code])) if len(apps[code]) == 1 else ""
        return f"{app or only}:{code}"

    return {value: key(value) for value in values}


def _app_of(value: str) -> str:
    before = value.partition("****")[0]
    return next((name for name, pattern in _APP_NAMES.items() if pattern.search(before)), "")


class CodedText:
    """带代号的文字。

    代号里的字母不是原文，规则不能把它当成词，所以规则只看 plain（去掉代号的样子），
    位置也按 plain 算；要给人看的时候再用 slice 把代号放回去。
    """

    def __init__(self, text: str) -> None:
        self.plain = CODE_RE.sub("", text)
        # 代号在 plain 里的位置 → 代号，从前往后排
        self._codes = {
            match.start() - 4 * number: match.group()
            for number, match in enumerate(CODE_RE.finditer(text))
        }
        self._places = list(self._codes)

    def slice(self, start: int, end: int) -> str:
        """plain[start:end] 带上代号。一头正好落在带代号的星号中间时，往外放到整个露出来。"""
        near = self._places[bisect_right(self._places, start) : bisect_left(self._places, end + 4)]
        for at in near:
            start = at - 4 if at - 4 < start < at else start
            end = at if at - 4 < end < at else end
        pieces: list[str] = []
        for at in near:
            if start < at <= end:
                pieces += [self.plain[start:at], self._codes[at]]
                start = at
        return "".join([*pieces, self.plain[start:end]])

    def code_at(self, position: int) -> str | None:
        """plain 里到这个位置结束的星号，后面跟着哪个代号。"""
        return self._codes.get(position)


# ---------- 密钥 ----------


def visitor_key(owner: str) -> bytes:
    """每位访客一把。大家共用案件时 owner 是空字符串，也照样能用。"""
    return hmac.new(_server_secret(), b"visitor\0" + owner.encode(), hashlib.sha256).digest()


def _server_secret() -> bytes:
    if secret := os.environ.get(SECRET_ENV):
        if len(secret) < MIN_SECRET_LENGTH:
            raise RuntimeError(f"{SECRET_ENV} 太短，至少要 {MIN_SECRET_LENGTH} 个随机字符")
        return secret.encode()
    return _secret_from_file(SECRET_PATH).encode()


def check_secret() -> None:
    """启动时调用。密钥不能用就别开门，免得等到有人分析时才出错。"""
    _server_secret()


@lru_cache(maxsize=1)
def _secret_from_file(path: Path) -> str:
    if not path.exists():
        _create_secret_file(path)
    secret = path.read_text(encoding="ascii")
    if len(secret) < MIN_SECRET_LENGTH:
        raise RuntimeError(f"{path.name} 内容不完整，删掉它会重新生成")
    return secret


def _create_secret_file(path: Path) -> None:
    """先写临时文件再改名，别的进程不会读到半截；mkstemp 建的文件只有本人能读写。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(prefix=f"{path.name}-", dir=path.parent)
    try:
        with os.fdopen(handle, "w", encoding="ascii") as file:
            file.write(secrets.token_hex(32))
        # 两个进程同时建时，先到的算数
        with contextlib.suppress(FileExistsError):
            os.link(temporary, path)
    finally:
        os.unlink(temporary)


# ---------- 在一次请求里使用 ----------

# 用 ContextVar，不放进流水线的状态：状态会被追踪工具整个记下来，密钥不能进去
_current_code_book: ContextVar[CodeBook | None] = ContextVar("code_book", default=None)


@contextlib.contextmanager
def codes_for_visitor(owner: str) -> Iterator[None]:
    """with 里面的分析给这位访客的号码加代号；在外面打码只留星号。"""
    token = _current_code_book.set(CodeBook(visitor_key(owner)))
    try:
        yield
    finally:
        _current_code_book.reset(token)


def current_code_book() -> CodeBook | None:
    return _current_code_book.get()
