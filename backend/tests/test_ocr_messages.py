from __future__ import annotations

import random
import re
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.core import safety
from backend.core.ocr_masking import LOOKALIKE
from backend.core.ocr_messages import OcrMessage, build_messages
from backend.core.ocr_pages import TSV_HEADER, parse_tsv
from backend.core.pseudonym import CodeBook, code_for, code_in
from backend.main import app
from scripts import ocr_image_payload

Token = tuple[str, float] | tuple[str, float, int]
client = TestClient(app)
TIFF_BYTES = b"II*\x00" + b"\x00" * 32


def _width(text: str, height: int) -> int:
    return sum(height if "\u3000" <= char else round(height * 0.55) for char in text)


def _tsv(
    *pages: list[list[Token]], height: int = 27, newline: str = "\n", engine: int = 5
) -> str:
    """一页是若干行，一行是若干个 (字, 把握[, 离前一个词多远])。把握在 4.x 里是整数，5.x 里是小数。"""
    rows = [TSV_HEADER]
    for number, lines in enumerate(pages, 1):
        rows.append(f"1\t{number}\t0\t0\t0\t0\t0\t0\t600\t200\t-1\t")
        for line_number, tokens in enumerate(lines, 1):
            top = 20 + (line_number - 1) * 40
            left = 20
            for word_number, token in enumerate(tokens, 1):
                text, confidence = token[0], token[1]
                left += (token[2] if len(token) > 2 else 2) if word_number > 1 else 0
                width = _width(text, height)
                rows.append(
                    f"5\t{number}\t1\t1\t{line_number}\t{word_number}\t"
                    f"{left}\t{top}\t{width}\t{height}\t{confidence if engine == 4 else float(confidence)}\t{text}"
                )
                left += width
    return newline.join(rows) + newline


def _read(*pages: list[list[Token]]) -> list[OcrMessage]:
    return build_messages([parse_tsv(_tsv(*pages))])


def _vote(*readings: list[list[Token]]) -> OcrMessage:
    """同一条消息的几种读法。"""
    return build_messages([parse_tsv(_tsv(reading)) for reading in readings])[0]


def _marked(message: OcrMessage) -> list[tuple[str, str | None]]:
    return [(part.text, part.other) for part in message.parts if part.kind == "doubt"]


# ---------- 读 TSV ----------


def test_tsv_survives_windows_newlines_quotes_and_broken_rows() -> None:
    raw = _tsv([[('"他说', 90), ("好", 90)], [("行", 90)]], newline="\r\n") + "5\t1\t坏行\r\n"
    page = parse_tsv(raw)[0]
    assert [[word.text for word in line] for line in page.lines] == [['"他说', "好"], ["行"]]


def test_tsv_without_header_is_rejected() -> None:
    with pytest.raises(ValueError, match="TSV header"):
        parse_tsv("图片里写着：联系 13812345678")


def test_one_row_split_into_two_lines_is_put_back_in_reading_order() -> None:
    rows = [TSV_HEADER, "1\t1\t0\t0\t0\t0\t0\t0\t400\t80\t-1\t"]
    rows.append("5\t1\t1\t1\t1\t1\t100\t20\t80\t27\t93\t订单？")
    rows.append("5\t1\t2\t1\t1\t1\t20\t22\t54\t27\t94\t哪个")
    assert build_messages([parse_tsv("\n".join(rows))])[0].text == "哪个订单？"


def test_wrapped_chinese_is_joined_but_a_deliberate_line_break_is_kept() -> None:
    full = [("今晚八点老师带着做首单体", 95)]
    assert _read([full, [("验，先到先得", 95)]])[0].text == "今晚八点老师带着做首单体验，先到先得"
    assert _read([[("收到", 95)], full])[0].text == "收到\n今晚八点老师带着做首单体"


def test_spaces_follow_the_gap_between_words() -> None:
    line = [("押金", 95), ("200", 95, 9), ("元，返", 95, 9), ("260", 95, 2)]
    assert _read([line])[0].text == "押金 200 元，返260"


# ---------- 几种读法投票 ----------


def test_agreement_leaves_nothing_marked() -> None:
    message = _vote([[("怎么收费？", 90)]], [[("怎么收费？", 92)]])
    assert message.text == "怎么收费？"
    assert _marked(message) == []


def test_disagreement_is_marked_with_the_other_reading() -> None:
    message = _vote([[("返", 95), ("260", 95), ("元", 95)]], [[("返", 94), ("Z60", 80), ("元", 94)]])
    assert message.text == "返260元"
    assert _marked(message) == [("2", "Z")]


def test_one_odd_reading_out_of_four_is_outvoted() -> None:
    good = [[("先垫钱", 95)]]
    assert _marked(_vote(good, good, good, [[("先热钱", 90)]])) == []


def test_half_width_punctuation_is_not_a_disagreement() -> None:
    assert _marked(_vote([[("怎么收费？", 95)]], [[("怎么收费?", 90)]])) == []


def test_low_confidence_is_marked_even_when_readings_agree() -> None:
    message = _vote([[("两", 95), ("干", 40), ("三", 95)]], [[("两", 95), ("干", 42), ("三", 95)]])
    assert _marked(message) == [("干", None)]


def test_fuller_reading_wins_over_a_short_confident_one() -> None:
    short = [[("想做的先加我，备", 97)]]
    full = [[("想做的先加我，备注副业", 88)]]
    assert _vote(short, full).text == "想做的先加我，备注副业"


def test_characters_missing_from_the_chosen_reading_are_pointed_out() -> None:
    message = _vote([[("我试试，么提现这一种更长", 95)]], [[("我试试，怎么提现", 90)]])
    assert ("么", "怎么") in _marked(message)


def test_message_nobody_could_read_stays_in_the_list_as_empty() -> None:
    messages = build_messages([parse_tsv(_tsv([[("在吗", 95)]], []))])
    assert [message.text for message in messages] == ["在吗", ""]
    assert messages[1].parts == [] and messages[1].read == []


def test_stray_closing_quote_becomes_a_marked_question_mark() -> None:
    message = _read([[("那你电话多少”我的是这个", 90)]])[0]
    assert message.text == "那你电话多少？我的是这个"
    assert _marked(message) == [("？", None)]
    assert _read([[("他说“好”", 90)]])[0].text == "他说“好”"


def test_readings_must_cover_the_same_messages() -> None:
    one = parse_tsv(_tsv([[("在吗", 95)]]))
    two = parse_tsv(_tsv([[("在吗", 95)]], [[("在", 95)]]))
    with pytest.raises(ValueError, match="same messages"):
        build_messages([one, two])


# ---------- 打码 ----------

PHONE = "13800138000"
CARD = "6222021234567890123"


@pytest.mark.parametrize(
    ("pages", "secret"),
    [
        ([[[("电话", 95), ("138", 90, 9), ("00138000", 88)]]], PHONE),
        ([[[("电话", 95), ("1380", 90, 9), ("0138", 88, 9), ("000", 90, 9)]]], PHONE),
        ([[[("打", 95), ("1380", 90, 9)], [("0138000", 90), ("找我", 95, 9)]]], PHONE),
        ([[[("13", 90)], [("80013", 90)], [("8000", 90)]]], PHONE),
        ([[[("1380013", 90)]], [[("8000", 90)]]], PHONE),
        ([[[("138OO138OOO", 35)]]], PHONE),
        ([[[("l38", 35), ("00138000", 50)]]], PHONE),
        ([[[("138001380001", 42)]]], PHONE),
        ([[[("转到客服", 95), ("138001", 42)]]], PHONE),
        ([[[("6222", 90), ("0212", 90, 9), ("3456", 90, 9)], [("7890", 90), ("123", 90, 9)]]], CARD),
    ],
    ids=[
        "同行两段", "同行三段", "折两行", "折三行", "跨两条消息", "0 认成 O", "1 认成 l", "多认一位",
        "只认出前半截", "卡号折行",
    ],
)
def test_split_or_misread_numbers_are_hidden(pages: list[list[list[Token]]], secret: str) -> None:
    messages = _read(*pages)
    seen = "".join(message.text for message in messages).translate(LOOKALIKE)
    assert not any(secret[at : at + 4] in seen for at in range(len(secret) - 3))
    assert "****" in "".join(message.text for message in messages)


@pytest.mark.parametrize(
    ("tokens", "expected"),
    [
        ([("先加", 95), ("wx_demo7788", 90, 9), ("领步骤", 95, 9)], "先加 wx_**** 领步骤"),
        ([("先加", 95), ("wxdemo7788", 90), ("领步骤", 95)], "先加wx_****领步骤"),
        ([("飞机", 95), ("tg_demo_", 90), ("leo99", 90, 12), ("，别说", 95)], "飞机tg_****，别说"),
        ([("核对", 95), ("https://a-b.example.com/a1", 90, 9)], "核对 ****"),
        ([("核对", 95), ("https:", 90, 9), ("//a-b.example.com/a1", 90, 9)], "核对 ****"),
    ],
)
def test_accounts_and_links_keep_only_a_recognisable_prefix(tokens: list[Token], expected: str) -> None:
    assert _read([tokens])[0].text == expected


@pytest.mark.parametrize(
    "tokens",
    [
        [("押金", 95), ("200", 95, 9), ("元返", 95, 9), ("260", 95, 9), ("元", 95, 9)],
        [("3200", 95), ("3500", 95, 9), ("3800", 95, 9), ("4200", 95, 9), ("都有", 95, 9)],
        [("下午", 95), ("3:30", 95, 9), ("在", 95, 9), ("301", 95, 9), ("教室", 95, 9)],
        [("1TRX", 80), ("转账", 95)],
        [("一共", 95), ("120000", 95, 9), ("元", 95, 9)],
    ],
)
def test_ordinary_numbers_are_left_alone(tokens: list[Token]) -> None:
    message = _read([tokens])[0]
    assert "****" not in message.text
    assert message.hide == []


def test_number_seen_by_only_one_reading_is_still_hidden() -> None:
    message = _vote([[("找我", 95), ("老师说加他就行呢哦", 95)]], [[("找我", 60), (PHONE, 60)]])
    assert PHONE not in message.text
    assert message.text.startswith("找我****")


def test_hidden_words_are_covered_on_every_page_they_appear() -> None:
    message = _vote([[("电话", 95), (PHONE, 95, 9)]], [[("电话", 90), (PHONE, 90, 9)]])
    assert len(message.hide) == 2
    box = message.hide[0]
    # 整个词盖住，四周再宽一点
    assert box.x < 20 + 54 + 9 and box.x + box.width > 20 + 54 + 9 + _width(PHONE, 27)
    assert box.y < 20 and box.y + box.height > 47


def test_cover_reaches_the_neighbouring_words() -> None:
    """Tesseract 的框漏掉号码第一位时，那一位落在两个词中间的空当里，也要盖住。"""
    [box] = _read([[("电话", 95), (PHONE, 95, 20), ("找我", 95, 20)]])[0].hide
    phone_left = 20 + 54 + 20
    assert box.x == 20 + 54
    assert box.x + box.width == phone_left + _width(PHONE, 27) + 20


def test_cover_goes_past_the_neighbours_when_positions_are_rough() -> None:
    """4.x 的字框能差一个字宽，邻字的框也不准，号码末位会落在盖住的地方外面。"""
    tokens = [[("电话", 95), (PHONE, 95, 20), ("找我", 95, 20)]]
    phone_left, phone_right = 20 + 54 + 20, 20 + 54 + 20 + _width(PHONE, 27)
    [box] = build_messages([parse_tsv(_tsv(tokens, engine=4))])[0].hide

    assert box.x <= phone_left - 27
    assert box.x + box.width >= phone_right + 27


def test_read_lines_reach_further_when_positions_are_rough() -> None:
    """不然每条都认全了，页面还会说「这条可能没认全」。"""
    line = [[("行，我买清洁剂", 95)]]
    [[exact], [wide]] = [
        build_messages([parse_tsv(_tsv(line, engine=engine))])[0].read for engine in (5, 4)
    ]

    assert wide.x == max(0, exact.x - exact.height)
    assert wide.x + wide.width == exact.x + exact.width + exact.height


def test_words_keep_the_order_they_were_read_in() -> None:
    """4.1.1 把「一半」认对了，报的位置却是「半」在前；照位置排就成了「半一」。"""
    rows = [
        TSV_HEADER,
        "1\t1\t0\t0\t0\t0\t0\t0\t600\t200\t-1\t",
        "5\t1\t1\t1\t1\t1\t176\t34\t52\t28\t92\t先付",
        "5\t1\t1\t1\t1\t2\t262\t34\t15\t28\t93\t一",
        "5\t1\t1\t1\t1\t3\t256\t30\t41\t46\t93\t半",
    ]
    assert build_messages([parse_tsv("\n".join(rows))])[0].text == "先付一半"


def test_one_row_split_in_two_is_joined_from_left_to_right() -> None:
    rows = [
        TSV_HEADER,
        "1\t1\t0\t0\t0\t0\t0\t0\t600\t200\t-1\t",
        "5\t1\t1\t1\t1\t1\t300\t30\t54\t27\t93.5\t再说",
        "5\t1\t2\t1\t1\t1\t20\t32\t54\t27\t93.5\t明天",
    ]
    assert build_messages([parse_tsv("\n".join(rows))])[0].text == "明天再说"


def test_random_splits_never_leak_four_digits_in_a_row() -> None:
    dice = random.Random(7)
    confused = {"0": "OoD", "1": "lI", "2": "Z", "5": "S", "8": "B", "6": "G", "9": "g"}
    for _ in range(1500):
        kind = dice.choice(["phone", "card", "account"])
        secret = {
            "phone": "1" + dice.choice("3456789") + "".join(dice.choices("0123456789", k=9)),
            "card": "6222" + "".join(dice.choices("0123456789", k=15)),
            "account": "wx_" + "".join(dice.choices("abcdefghkmnprtuvwxy", k=4))
            + "".join(dice.choices("0123456789", k=3)),
        }[kind]
        shown = "".join(
            dice.choice(confused[char]) if kind != "account" and char in confused and dice.random() < 0.08 else char
            for char in secret
        )
        cuts = sorted(dice.sample(range(1, len(shown)), dice.choice([0, 1, 2, 3])))
        pieces = [shown[start:end] for start, end in zip([0, *cuts], [*cuts, len(shown)])]
        lines: list[list[Token]] = [[("老师", 95)]]
        for number, piece in enumerate(pieces):
            if number and dice.random() < 0.35:
                lines.append([])
            gap = dice.choice([1, 2, 3, 4, 6] if kind == "account" else [1, 3, 6, 9])
            lines[-1].append((piece, dice.choice([95, 90, 70, 45, 20]), gap))
        text = re.sub(r"\s", "", _read([*lines, [("找我", 95)]])[0].text).translate(LOOKALIKE)
        hidden = shown.translate(LOOKALIKE)
        assert not any(hidden[at : at + 4] in text for at in range(len(hidden) - 3)), (pieces, text)


@pytest.mark.parametrize(
    "value",
    [
        "联系 13812345678 或访问 https://bad.example/a",
        "加微信 wx_demo7788，QQ群 123456789，邮箱 li@example.com",
        "卡号 6222 0212 3456 7890 123，电话（138）0013-8000",
        "请您先添加我 @nb3344bot，/qd@nb3344bot",
        "没有号码的普通一句话",
    ],
)
def test_spans_follow_the_same_rules_as_plain_text_masking(value: str) -> None:
    spans, _flags = safety.find_sensitive_spans(value)
    covered = {at for start, end in spans for at in range(start, end)}
    left = "".join(char for at, char in enumerate(value) if at not in covered)
    assert left == safety.mask_sensitive_text(value).replace("****", "")


def test_message_is_covered_whole_if_a_number_slips_through(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("backend.core.ocr_messages.hide_sensitive", lambda _pages: None)
    message = _read([[("电话", 95), (PHONE, 95, 9)]])[0]
    assert message.text == "****"
    assert [(box.width, box.height) for box in message.hide] == [(600, 200)]


# ---------- 代号 ----------

KEY = b"only-for-tests" * 3
OTHER_PHONE = "13900002222"


def _coded(*pages: list[list[Token]]) -> list[str]:
    return [
        message.text
        for message in build_messages([parse_tsv(_tsv(*pages))], lambda value: code_for(value, KEY))
    ]


def _mask(value: str) -> str:
    return f"****{code_for(value, KEY)}"


@pytest.mark.parametrize(
    ("pages", "expected"),
    [
        ([[[("电话", 95), (PHONE, 95, 9), ("找我", 95, 9)]]], [f"电话 {_mask(PHONE)} 找我"]),
        ([[[("电话", 95), ("138", 90, 9), ("OO13", 88, 9), ("8000", 90, 9)]]], [f"电话 {_mask(PHONE)}"]),
        ([[[("打", 95), ("1380", 90, 9)], [("0138000", 90), ("找我", 95, 9)]]], [f"打 {_mask(PHONE)}\n{_mask(PHONE)} 找我"]),
        ([[[("电话", 95), ("1380013", 90, 9)]], [[("8000", 90)]]], [f"电话 {_mask(PHONE)}", _mask(PHONE)]),
        ([[[("先加", 95), ("wx_demo7788", 90, 9)]]], [f"先加 wx_{_mask('wx_demo7788')}"]),
        ([[[("核对", 95), ("https:", 90, 9), ("//a.example.com/b1", 90, 9)]]],
         [f"核对 {_mask('https://a.example.com/b1')}"]),
    ],
    ids=["整个认出", "同行拆开", "折行", "跨两条消息", "账号", "链接拆开"],
)
def test_number_gets_the_code_of_the_whole_number(
    pages: list[list[list[Token]]], expected: list[str]
) -> None:
    """拆开认、认成 O 的，代号也和粘贴的文字里那个完整的号一样。"""
    assert _coded(*pages) == expected


@pytest.mark.parametrize(
    "lines",
    [
        [[("电话", 95), (PHONE, 95, 9), (OTHER_PHONE, 95, 9)]],
        [[("电话", 95), (PHONE, 95, 9)], [(OTHER_PHONE, 95)]],
        [[("电话", 95), ("138", 95, 9), ("0013", 95, 9), ("8000", 95, 9)],
         [("139", 95), ("0000", 95, 9), ("2222", 95, 9)]],
    ],
    ids=["挨着写", "一行一个", "一行一个还各自拆开"],
)
def test_two_phones_side_by_side_get_two_codes(lines: list[list[Token]]) -> None:
    assert _coded(lines) == [f"电话 {_mask(PHONE)} {_mask(OTHER_PHONE)}"]


@pytest.mark.parametrize(
    ("first", "second"),
    [(["@tgstar99"], ["@star99"]), (["zhang****88"], ["zhang****21"]), (["12345", "6789"], ["12345", "0000"])],
    ids=["账号自己以 tg 开头", "送来时打过一半", "中间隔开"],
)
def test_two_people_in_pictures_never_share_a_code(first: list[str], second: list[str]) -> None:
    one, other = (
        code_in(_coded([[("QQ", 95), *((word, 90, 9) for word in words)]])[0]) for words in (first, second)
    )
    assert one is None or one != other


def test_codes_do_not_change_what_is_covered_in_the_picture() -> None:
    page = [[("先加", 95), ("wx_demo7788", 90, 9), ("或", 95, 9), (PHONE, 95, 9)]]
    plain, coded = (
        build_messages([parse_tsv(_tsv(page))], code_of)[0] for code_of in (None, CodeBook(KEY))
    )
    assert coded.hide == plain.hide and coded.read == plain.read
    assert coded.text != plain.text
    assert "".join(part.text for part in coded.parts) == coded.text
    assert not safety.contains_unmasked_sensitive_value(coded.text)


# ---------- 调 Tesseract ----------


def _runner(outputs: dict[str, str], seen: list[list[str]], *, missing_chinese: bool = False):
    def run(command: list[str], **options: object) -> subprocess.CompletedProcess[bytes]:
        seen.append(command)
        assert options["timeout"] == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        if missing_chinese and "chi_sim" in command:
            raise subprocess.CalledProcessError(
                1, command, output=b"", stderr=b"Error opening data file /tessdata/chi_sim.traineddata"
            )
        mode = command[command.index("--psm") + 1]
        return subprocess.CompletedProcess(command, 0, stdout=outputs[mode].encode(), stderr=b"")

    return run


def _picture(tmp_path: Path) -> Path:
    path = tmp_path / "messages.tif"
    path.write_bytes(TIFF_BYTES)
    return path


def test_two_sizes_and_two_layout_modes_give_four_readings(tmp_path: Path) -> None:
    seen: list[list[str]] = []
    small = [[("返", 95), ("260", 95)]]
    outputs = {"6": _tsv(small, [[("返", 95), ("Z60", 70)]]), "11": _tsv(small, small)}
    result = ocr_image_payload.build_messages_result(_picture(tmp_path), runner=_runner(outputs, seen))
    assert [message.text for message in result.messages] == ["返260"]
    assert _marked(result.messages[0]) == []
    assert result.ocr_mode == ocr_image_payload.OCR_MODE_MESSAGES
    assert [command[3:5] for command in seen] == [["-l", "chi_sim"]] * 2


def test_missing_chinese_pack_falls_back_once_and_says_so(tmp_path: Path) -> None:
    seen: list[list[str]] = []
    page = [[("hello", 95)]]
    outputs = {"6": _tsv(page, page), "11": _tsv(page, page)}
    result = ocr_image_payload.build_messages_result(
        _picture(tmp_path), runner=_runner(outputs, seen, missing_chinese=True)
    )
    assert result.messages[0].text == "hello"
    assert result.warnings == [ocr_image_payload.MISSING_CHINESE_LANGUAGE_WARNING]
    assert ["-l" in command for command in seen] == [True, False, False]


def test_plain_screenshot_warns_when_tesseract_quietly_skips_the_chinese_pack(tmp_path: Path) -> None:
    """真的 Tesseract 有英文包、没中文包时返回 0，只在 stderr 里提一句。"""

    def run(command: list[str], **_options: object) -> subprocess.CompletedProcess[bytes]:
        stderr = b"Failed loading language 'chi_sim'\n"
        return subprocess.CompletedProcess(command, 0, stdout=b"hello there", stderr=stderr)

    image = tmp_path / "shot.png"
    image.write_bytes(b"fake image bytes")
    result = ocr_image_payload.build_payload_result(image, runner=run)
    assert result.ocr_mode == ocr_image_payload.OCR_MODE_DEFAULT_FALLBACK
    assert result.warnings == [ocr_image_payload.MISSING_CHINESE_LANGUAGE_WARNING]


def test_plain_screenshot_says_how_many_lines_were_left_out(tmp_path: Path) -> None:
    def run(command: list[str], **_options: object) -> subprocess.CompletedProcess[bytes]:
        text = "怎么收费\n老师带单 操作时间 9点\n老师带单 操作时间 9点\n"
        return subprocess.CompletedProcess(command, 0, stdout=text.encode(), stderr=b"")

    image = tmp_path / "shot.png"
    image.write_bytes(b"fake image bytes")
    result = ocr_image_payload.build_payload_result(image, runner=run)
    assert result.warnings == ["有 1 行像杂字，没有放进来，请对照原图看有没有漏掉的话。"]


def test_page_count_that_does_not_pair_up_is_rejected(tmp_path: Path) -> None:
    outputs = {"6": _tsv([[("在吗", 95)]])}
    with pytest.raises(ValueError, match="one page per size"):
        ocr_image_payload.build_messages_result(_picture(tmp_path), runner=_runner(outputs, []))


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (FileNotFoundError("tesseract"), "tesseract CLI is required"),
        (subprocess.TimeoutExpired("tesseract", 15), "OCR timed out"),
        (subprocess.CalledProcessError(1, "tesseract", stderr=b"bad page"), "OCR failed: bad page"),
    ],
)
def test_tesseract_failures_are_reported_the_same_way(
    tmp_path: Path, error: Exception, message: str
) -> None:
    def run(_command: list[str], **_options: object) -> subprocess.CompletedProcess[bytes]:
        raise error

    with pytest.raises(RuntimeError, match=message):
        ocr_image_payload.build_messages_result(_picture(tmp_path), runner=run)


# ---------- 接口 ----------


def _post(name: str = "messages.tif", body: bytes = TIFF_BYTES, kind: str = "image/tiff"):
    return client.post("/api/ocr/messages", files={"image": (name, body, kind)})


def test_endpoint_returns_parts_and_boxes(monkeypatch: pytest.MonkeyPatch) -> None:
    messages = [_vote([[("电话", 95), (PHONE, 95, 9)]], [[("电活", 80), (PHONE, 90, 9)]])]
    paths: list[Path] = []
    codes: list[str] = []

    def fake(path: Path, *, code_of: safety.CodeOf) -> ocr_image_payload.OcrMessagesBuildResult:
        paths.append(path)
        codes.append(code_of(PHONE))
        return ocr_image_payload.OcrMessagesBuildResult(messages, "chi_sim-psm6+11", [])

    monkeypatch.setattr("backend.api.ocr.build_messages_result", fake)
    response = _post()
    assert response.status_code == 200
    message = response.json()["data"]["messages"][0]
    assert message["text"] == "电话 ****"
    assert {"kind": "doubt", "text": "话", "other": "活"} in message["parts"]
    assert set(message["hide"][0]) == {"page", "x", "y", "width", "height"}
    assert message["read"]
    assert PHONE not in response.text
    assert not paths[0].exists()
    assert len(codes[0]) == 4


def test_endpoint_only_takes_prepared_tiff() -> None:
    response = _post("shot.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 32, "image/png")
    assert response.status_code == 400
    assert "TIFF" in response.json()["detail"]


def test_busy_endpoint_tells_the_browser_when_to_retry(monkeypatch: pytest.MonkeyPatch) -> None:
    class Busy:
        def acquire(self, blocking: bool = True) -> bool:
            return False

    monkeypatch.setattr("backend.api.ocr._OCR_JOB_SEMAPHORE", Busy())
    response = _post()
    assert response.status_code == 429
    assert response.headers["retry-after"] == "2"


def test_oversized_upload_is_refused_before_it_is_received(monkeypatch: pytest.MonkeyPatch) -> None:
    async def never(_image: object) -> bytes:
        raise AssertionError("不该走到读文件这一步")

    monkeypatch.setattr("backend.api.ocr._read_upload_limited", never)
    response = client.post(
        "/api/ocr/messages",
        files={"image": ("messages.tif", TIFF_BYTES + b"\x00" * (6 * 1024 * 1024), "image/tiff")},
        headers={"Origin": "http://localhost:5173"},
    )
    assert response.status_code == 413
    assert response.json()["detail"] == "图片文件不能超过 5MB"
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
