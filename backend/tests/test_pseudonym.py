"""打码后的代号：同一个号同一个代号，不同的号不同，原号推不回来。例子里的号都是编的。"""

from __future__ import annotations

import random
import re
import stat
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from backend.core import pseudonym
from backend.core.pseudonym import (
    CODE_LETTERS,
    SECRET_ENV,
    CodeBook,
    CodedText,
    CodeKind,
    check_secret,
    code_for,
    code_in,
    codes_for_visitor,
    current_code_book,
    kind_of,
    same_number_keys,
    visitor_key,
)
from backend.core.safety import (
    contains_unmasked_sensitive_value,
    mask_sensitive_text,
    mask_sensitive_text_with_flags,
)

KEY = b"only-for-tests" * 3


# ---------- 算代号 ----------


@pytest.mark.parametrize(
    "spellings",
    [
        ["13800138000", "138 0013 8000", "138-0013-8000", "+8613800138000", "+86 138-0013-8000",
         "86 13800138000", "（138）0013-8000", "１３８００１３８０００", "电话：13800138000"],
        ["wx_lanlan_2291", "WX_Lanlan_2291", "lanlan_2291", "微信：lanlan_2291",
         "微信: wx_lanlan_2291", "vx lanlan_2291", "@lanlan_2291"],
        ["https://task.example.com/app", "https://task.example.com/app/", "http://Task.Example.com/app",
         "task.example.com/app", "www.task.example.com/app/", "https:/task.example.com/app"],
        ["li.hua@example.com", "Li.Hua@Example.com", "邮箱：li.hua@example.com"],
        ["6222021234567890123", "6222 0212 3456 7890 123", "6222-0212-3456-7890-123"],
        ["11010519900307123x", "11010519900307123X"],
    ],
    ids=["手机号", "账号", "链接", "邮箱", "银行卡号", "身份证号"],
)
def test_one_number_written_in_several_ways_gets_one_code(spellings: list[str]) -> None:
    assert len({code_for(spelling, KEY) for spelling in spellings}) == 1


def test_different_numbers_get_different_codes() -> None:
    values = ["13800138000", "13800138001", "wx_demo", "wx_demo1", "https://a.example.com/x",
              "https://a.example.com/y", "https://a.example.com/X", "123456789", "li@example.com"]
    assert len({code_for(value, KEY) for value in values}) == len(values)


def test_code_is_four_consonants_that_do_not_form_words() -> None:
    codes = [code_for(f"wx_demo{number}", KEY) for number in range(500)]
    assert all(re.fullmatch(f"[{CODE_LETTERS}]{{4}}", code) for code in codes)
    assert not set("aeiou") & set(CODE_LETTERS)


@pytest.mark.parametrize(
    ("template", "kind"),
    [
        ("wx_demo{}", CodeKind.ACCOUNT),
        ("13{:09}", CodeKind.CONTACT),
        ("demo{}@example.com", CodeKind.CONTACT),
        ("https://example.com/{}", CodeKind.LINK),
        ("https:Wexample.com/{}", CodeKind.LINK),
        ("6222{:015}", CodeKind.CARD),
        ("11010519900307{:03}X", CodeKind.IDENTITY),
    ],
)
def test_each_kind_has_its_own_codes(template: str, kind: CodeKind) -> None:
    """首字母按种类分开，所以电话和链接不会撞上同一个代号。"""
    assert {kind_of(code_for(template.format(number), KEY)) for number in range(300)} == {kind}


def test_two_numbers_that_land_on_one_code_are_not_taken_for_the_same() -> None:
    first: dict[str, str] = {}
    for number in range(100_000):
        value = f"wx_demo{number}"
        code = code_for(value, KEY)
        if code in first:
            break
        first[code] = value
    book = CodeBook(KEY)
    assert book(first[code]) == code
    assert book(value) == ""
    assert book(first[code]) == code
    assert mask_sensitive_text(f"联系 {value}。", book) == "联系 wx_****。"


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("tgirl88", "irl88"),
        ("wxyz123", "yz123"),
        ("vxiaobai77", "iaobai77"),
        ("qqzhang01", "zhang01"),
        ("wxid_abc12345", "abc12345"),
        ("微信 wxid_abc12345", "微信 abc12345"),
        ("kelly_88_", "kelly_88"),
        ("_kelly_88", "kelly_88"),
    ],
)
def test_letters_that_belong_to_the_account_are_kept(first: str, second: str) -> None:
    assert code_for(first, KEY) != code_for(second, KEY)


# ---------- 打码 ----------


@pytest.mark.parametrize(
    "text",
    ["微信 zhang****88", "微信 zhang wei 66", "微信 zhang san 77", "微信 zhang\nwei66"],
)
def test_account_that_may_be_half_masked_gets_no_code(text: str) -> None:
    """只遮住前半截时，代号只代表前半截，两个人会变成一个。"""
    assert code_in(mask_sensitive_text(text, CodeBook(KEY))) is None


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("微信 zhang****88", "微信 zhang****21"),
        ("微信 zhang wei 66", "微信 zhang san 77"),
        ("微信 zhang.wei_88", "微信 zhang.wei_99"),
        ("微信 kelly_88_", "微信 kelly_88"),
        ("加 @tgstar99 进群", "加 @star99 进群"),
        ("飞机 tgirl88", "飞机 irl88"),
        ("微信 wxyz123", "微信 yz123"),
        ("QQ qqzhang01", "QQ zhang01"),
        ("微信 wxid_abc12345", "微信 abc12345"),
    ],
)
def test_two_people_never_share_a_code(first: str, second: str) -> None:
    one, other = (code_in(mask_sensitive_text(text, CodeBook(KEY))) for text in (first, second))
    assert one is None or one != other


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("加微信 lanlan_2291 进群", "找 wx_lanlan_2291。"),
        ("电报 @demochain39", "备用 tg_demochain39"),
        ("QQ：445547889", "加QQ445547889领资料"),
        ("电话13800138000找我", "打 138 0013 8000"),
    ],
)
def test_one_account_keeps_its_code_in_different_sentences(first: str, second: str) -> None:
    one, other = (code_in(mask_sensitive_text(text, CodeBook(KEY))) for text in (first, second))
    assert one is not None and one == other


@pytest.mark.parametrize(
    ("text", "shown"),
    [
        ("想做的找 wx_demo7788 领步骤", "想做的找 wx_****{} 领步骤"),
        ("电话 138 0013 8000。", "电话 ****{}。"),
        ("打开 https://a.example.com/b，再说", "打开 ****{}，再说"),
        ("群号:123456789 见", "群号:****{} 见"),
    ],
)
def test_code_follows_the_mask(text: str, shown: str) -> None:
    masked = mask_sensitive_text(text, lambda _value: "kfmt")
    assert masked == shown.format("kfmt")
    assert mask_sensitive_text(text) == shown.format("")


def test_text_that_arrives_masked_is_left_alone() -> None:
    text = "先加 wx_****teach31，再联系 wx_****、tg_****kfmt，电话 138****8000"
    assert mask_sensitive_text(text, CodeBook(KEY)) == text.replace("138****8000", "****")


def test_flags_do_not_depend_on_codes() -> None:
    text = "电话 13800138000，微信 wx_demo7788，链接 https://a.example.com/b"
    assert mask_sensitive_text_with_flags(text)[1] == mask_sensitive_text_with_flags(
        text, CodeBook(KEY)
    )[1]


def test_letters_after_a_number_do_not_run_into_the_code() -> None:
    masked = mask_sensitive_text("电话13800138000abc", lambda _value: "kfmt")
    assert masked == "电话****kfmt abc"
    assert code_in(masked) == "kfmt"


def test_slices_never_cut_a_code_in_half() -> None:
    text = CodedText("先加 wx_****kfmt 再打开 ****tvwx。")
    assert text.plain == "先加 wx_**** 再打开 ****。"
    for start in range(len(text.plain)):
        for end in range(start + 1, len(text.plain) + 1):
            piece = text.slice(start, end)
            assert CodedText(piece).plain in text.plain
            assert piece.count("****") == len(re.findall(r"\*{4}(?:kfmt|tvwx)", piece))


WORDINGS = {
    "phone": ["电话 {} 找李姐", "微信同号{}，先到先得", "报名请致电{}", "{}是我的号", "手机号：{}。"],
    "account": ["加微信 wx_{} 领步骤", "加V：{}，备注副业", "微信：{}", "想做的私聊 wx_{}"],
    "link": ["打开 https://{} 注册", "链接 https://{}/ 别外传", "换这个：http://{}，先进群"],
    "email": ["发到 {} 就行", "邮箱：{}，今晚截止"],
}


def _random_secret(dice: random.Random, kind: str) -> str:
    def letters(count: int) -> str:
        return "".join(dice.choices("abcdefghijkmnpqrstuvwxyz", k=count))

    def digits(count: int) -> str:
        return "".join(dice.choices("0123456789", k=count))

    return {
        "phone": lambda: f"1{dice.choice('3456789')}{digits(9)}",
        "account": lambda: f"{letters(4)}{dice.choice(['', '_'])}{letters(2)}{digits(4)}",
        "link": lambda: f"{letters(6)}.example.com/{letters(3)}{digits(3)}",
        "email": lambda: f"{letters(5)}{digits(3)}@example.com",
    }[kind]()


def _respell(dice: random.Random, kind: str, secret: str) -> str:
    if kind == "phone":
        gap = dice.choice(["", " ", "-"])
        return dice.choice(["", "+86 ", "+86"]) + gap.join([secret[:3], secret[3:7], secret[7:]])
    if kind in ("account", "email"):
        return dice.choice([secret, secret.upper(), secret.capitalize()])
    return secret


def test_random_numbers_never_leak_and_keep_one_code_each() -> None:
    dice = random.Random(20260102)
    for _ in range(1500):
        kind = dice.choice(list(WORDINGS))
        secret, book = _random_secret(dice, kind), CodeBook(KEY)
        codes = set()
        for wording in dice.sample(WORDINGS[kind], 2):
            text = wording.format(_respell(dice, kind, secret))
            masked = mask_sensitive_text(text, book)
            # 有的邮箱会露出 @ 后面的公共域名，别的都不能露
            private = secret.partition("@")[0]
            assert not any(
                private[at : at + 4] in masked.lower() for at in range(len(private) - 3)
            ), (text, masked)
            assert not contains_unmasked_sensitive_value(masked), masked
            assert mask_sensitive_text(masked, book) == masked
            assert mask_sensitive_text(masked) == masked
            codes.add(code_in(masked))
        assert codes == {code_for(secret, KEY)}, secret


def test_same_code_under_two_apps_is_two_accounts() -> None:
    """送来时就打过码的，尾巴可能碰巧和代号一样。"""
    keys = same_number_keys(["wx_****bcdf", "微信 ****bcdf", "tg_****bcdf", "****bcdf", "****kfmt", "QQ ****kfmt", "没有号"])

    assert keys["wx_****bcdf"] == keys["微信 ****bcdf"] != keys["tg_****bcdf"]
    assert keys["****bcdf"] not in (keys["wx_****bcdf"], keys["tg_****bcdf"])
    assert keys["****kfmt"] == keys["QQ ****kfmt"]
    assert keys["没有号"] == "没有号"


# ---------- 密钥 ----------


@pytest.fixture
def secret_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.delenv(SECRET_ENV, raising=False)
    path = tmp_path / "cases" / ".code-secret"
    monkeypatch.setattr(pseudonym, "SECRET_PATH", path)
    pseudonym._secret_from_file.cache_clear()
    yield path
    pseudonym._secret_from_file.cache_clear()


def test_each_visitor_has_a_separate_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(SECRET_ENV, "first-" * 6)
    keys = {visitor_key("visitor-a"), visitor_key("visitor-b"), visitor_key("")}
    assert len(keys) == 3
    assert visitor_key("visitor-a") in keys
    monkeypatch.setenv(SECRET_ENV, "second-" * 6)
    assert visitor_key("visitor-a") not in keys


def test_secret_file_is_made_once_and_kept(secret_path: Path) -> None:
    first = visitor_key("")
    secret = secret_path.read_text(encoding="ascii")
    assert re.fullmatch(r"[0-9a-f]{64}", secret)
    pseudonym._secret_from_file.cache_clear()
    assert visitor_key("") == first
    assert [path.name for path in secret_path.parent.iterdir()] == [".code-secret"]


@pytest.mark.skipif(sys.platform == "win32", reason="Windows 不看这组权限位")
def test_secret_file_is_for_the_owner_only(secret_path: Path) -> None:
    visitor_key("")
    assert stat.S_IMODE(secret_path.stat().st_mode) == 0o600


def test_starting_twice_at_once_still_gives_one_secret(secret_path: Path) -> None:
    with ThreadPoolExecutor(8) as pool:
        keys = set(pool.map(lambda _number: visitor_key(""), range(32)))
    assert len(keys) == 1


def test_damaged_secret_file_stops_instead_of_using_a_guessable_key(secret_path: Path) -> None:
    secret_path.parent.mkdir(parents=True)
    secret_path.write_text("abc", encoding="ascii")
    with pytest.raises(RuntimeError, match="删掉它会重新生成") as error:
        visitor_key("")
    assert "abc" not in str(error.value)


def test_short_secret_in_the_environment_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(SECRET_ENV, "abc")
    with pytest.raises(RuntimeError, match="P2I_CODE_SECRET 太短，至少要 32 个随机字符") as error:
        check_secret()
    assert "abc" not in str(error.value)


def test_secret_file_is_ignored_by_git() -> None:
    root = Path(__file__).resolve().parents[2]
    assert "data/cases/.code-secret*" in (root / ".gitignore").read_text(encoding="utf-8").split()


def test_codes_are_only_given_inside_a_visit() -> None:
    assert current_code_book() is None
    with codes_for_visitor("visitor-a"):
        book = current_code_book()
        assert book is not None
        assert book("13800138000") == code_for("13800138000", visitor_key("visitor-a"))
    assert current_code_book() is None
