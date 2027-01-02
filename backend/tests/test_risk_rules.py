"""不用大模型时，一条消息判没判、判成什么、依据是哪几个字。例句都是编的。"""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from backend.agents import classify_extract, compliance_clean
from backend.agents.report_generate import rule_note
from backend.agents.meaning_parts import find_parts
from backend.agents.risk_rules import _best_hits, _whole_words, benign_clause_spans, judge
from backend.core.spelling import PlainText
from contracts.enums import EntityType, RiskLevel, RiskType
from contracts.models import CleanIntel, Entity, EvidenceItem, RawIntelInternal, RiskFinding

_ROOT = Path(__file__).resolve().parents[2]
FRAUD, JOB, TRADE = RiskType.FRAUD_TRAFFIC, RiskType.JOB_SCAM, RiskType.ACCOUNT_TRADE
TOOL, CHEAT, OTHER = RiskType.TOOL_TRADE, RiskType.CHEATING, RiskType.OTHER


def _clean(*texts: str) -> list[CleanIntel]:
    return compliance_clean.run(
        [
            RawIntelInternal(
                id=f"intel-{number}",
                content=text,
                source_type="simulated",
                created_at="2026-06-01T00:00:00Z",
                source_policy="allowed",
            )
            for number, text in enumerate(texts)
        ]
    )


def _run(text: str) -> tuple[list[Entity], RiskFinding | None, list[EvidenceItem]]:
    entities, findings, evidence = classify_extract.run(_clean(text))
    return entities, next(iter(findings), None), evidence


def _quoted(text: str) -> list[str]:
    verdict = judge(text)
    assert verdict is not None
    return [text[start:end] for start, end in verdict.spans]


# ---------- 换个说法 ----------


@pytest.mark.parametrize(
    ("risk_type", "one", "other"),
    [
        (FRAUD, "今晚八点老师带着做首单体验", "老师晚上八点带着做首单体验"),
        (FRAUD, "跟着导师买，稳赚不赔，加我微信", "稳赚不赔的，导师怎么买你就怎么买，微信加我"),
        (FRAUD, "内部票明天涨停，想上车的私聊我", "想上车的私聊我，明天涨停的内部票"),
        (FRAUD, "贷款五万当天放款，先交五百验证费", "先交五百验证费，当天就放款，贷款五万"),
        (FRAUD, "您的包裹丢了，三倍赔您，请加我微信", "请加我微信，给您三倍赔偿，包裹是我们弄丢的"),
        (JOB, "押金 200 元，做完当天返260 元", "做完当天返 260 元，先交押金 200 元"),
        (JOB, "点一个赞两块钱，做完就结", "做完就结，点赞一个两块"),
        (TRADE, "高价收四件套，当面结清", "四件套高价收，结清当面"),
        (TRADE, "收款码借我用一天，一万给你一百", "一万给你一百，借我用一天你的收款码"),
        (TOOL, "自动加人软件，一天加五百个，不封号", "不封号，一天加五百个人，软件自动加人"),
        (TOOL, "能查老公的聊天记录，不用碰手机", "不用碰手机，老公的聊天记录也能查"),
        (CHEAT, "今晚跑刷量任务，完播率要像真人操作", "完播率做到像真人操作，今晚的任务是刷量"),
        (OTHER, "妈，我手机坏了，先转两千给老师", "先给老师转两千，妈，我手机坏了"),
        (OTHER, "恭喜您中奖，领奖先交税 500 元", "先交税 500 元才能领奖，恭喜您中奖了"),
    ],
)
def test_rewording_does_not_hide_a_scam(risk_type: RiskType, one: str, other: str) -> None:
    for text in (one, other):
        verdict = judge(text)
        assert verdict is not None, text
        assert verdict.risk_type == risk_type, text


@pytest.mark.parametrize(
    ("plain", "disguised"),
    [
        ("加微信 demo_x1 免费看带单", "➕薇 demo_x1 免費看带单"),
        ("进群领票，包赚", "进裙领票，包賺"),
        ("跑分日结，一天三百", "跑.分 日 结，一天叁佰元"),
        ("高价收银行卡，私聊", "高价收yin行ka，私聊"),
        ("做兼职点赞，一单5元", "做 兼 职 点 赞，一单５元"),
        ("高价收QQ号和银行卡", "高价收扣扣号和银行咔"),
        ("把身份证号码拍给我，验证码也发来", "把身份证号马拍给我，验证马也发来"),
        ("高价租你的QQ，一天五十", "高价租你的扣扣，一天五十"),
    ],
)
def test_disguised_spelling_is_judged_like_the_plain_one(plain: str, disguised: str) -> None:
    expected, actual = judge(plain), judge(disguised)

    assert expected is not None
    assert actual is not None
    assert actual.risk_type == expected.risk_type


def test_messages_in_the_sample_screenshot_are_found() -> None:
    shot = json.loads((_ROOT / "frontend/public/sample/chat.json").read_text(encoding="utf-8"))
    found = {
        message["text"]: finding.risk_type
        for message in shot["messages"]
        if (finding := _run(message["text"])[1]) is not None
    }

    assert any("押金" in text and risk_type == JOB for text, risk_type in found.items())
    assert any("公开区不方便" in text for text in found)


# ---------- 平常话 ----------


@pytest.mark.parametrize(
    "text",
    [
        "加我微信",
        "一小时五十",
        "要交押金",
        "房贷下个月放款",
        "老师带队",
        "名额不多，要来的赶紧联系我，今晚截止，进群说",
        "基金收益跌了，理财也不行",
        "客服说系统升级，您的账号暂时登录不了",
        "📈🚀💰🧧🔥✅",
        # 再搭一个「今天」「今晚」还是一样
        "今天股票跌了，基金也绿了",
        "今天基金收益跌了，理财也不行",
        "今晚美股开盘，群里又要熬夜了",
    ],
)
def test_one_thing_alone_is_not_enough(text: str) -> None:
    """光喊人、光聊投资、光报酬，都只是一样。"""
    assert judge(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "老师带毕业设计，想问的同学进群看群文件。",
        "体验课在周五晚上，进群看教室安排。",
        "新用户首单立减 8 元，有问题联系店员。",
        "请按流程提交申请，审批后联系人事备案。",
        "首单返 5 元红包，券发在群里了。",
        "销售佣金按流程申报，明细发在群里。",
        "网课回放已经上传到群文件。",
        "绕过施工路段，路线见群公告。",
        "测试环境可以绕过登录验证，说明在群文件里。",
        "大家绕过调查问卷第三题，群里说明原因。",
        "公开安全培训群今晚讨论账号安全，不收费用，不引导转账。",
        "反洗钱培训：联系我获取资料",
        "洗钱与转账案例讲解，禁止私下交易",
        "今天课程结束啦 ✅ 同学们辛苦了 😊",
    ],
)
def test_everyday_message_is_not_flagged(text: str) -> None:
    assert _run(text)[1] is None


@pytest.mark.parametrize(
    "text",
    [
        # 分摊
        "饭钱我先垫了两百，一人五十，转我",
        "电影票我先付了一百二，一人四十",
        "昨天唱歌我付的四百，你俩一人一百三",
        "房租我先交了，一人一千二，今天转给我",
        "打车我先付了六十，一人二十，转我微信",
        # 告诉人怎么找到自己
        "我手机坏了，有事找我打我老婆电话",
        "我手机掉水里了，这两天找我打家里座机",
        "我换手机号了，新号码发群里了，大家存一下",
        # 工钱
        "外卖站点招骑手，月入七八千，自带电动车",
    ],
)
def test_sharing_a_bill_or_a_new_number_is_not_flagged(text: str) -> None:
    assert judge(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "您名下账户涉嫌洗钱",
        "你涉嫌洗钱，赶紧联系民警",
        "我是市局刑侦的，你名下有张卡涉嫌洗钱",
        # 让他把钱转走，是骗他的钱，不是找他替人过账
        "您名下账户涉嫌洗钱，请把钱转到指定账户核查",
        "你名下的卡牵涉一宗贩毒案，请把资金转到指定账户核查，核查完原路退回",
        "你的卡涉嫌洗钱，把钱打到指定账户，查完退给你",
    ],
)
def test_accusing_the_reader_of_a_crime_is_fraud_not_account_trading(text: str) -> None:
    verdict = judge(text)

    assert verdict is not None
    assert verdict.risk_type == FRAUD


@pytest.mark.parametrize(
    "text",
    [
        "您提交的材料涉及犯罪记录证明，请补交",
        "你涉及的项目案子下周开会",
        "你有没有听说他涉嫌诈骗的事",
        "他的账户涉嫌诈骗被警方冻结了",
        "银行卡涉嫌洗钱被冻结怎么解",
        "您咨询的问题涉及刑事案件，建议找律师",
        "你写的小说涉及贩毒情节，平台不给过",
        "反洗钱系统提示您的账户涉及跨境汇款，请到柜台补材料",
    ],
)
def test_mentioning_a_case_is_not_accusing_the_reader(text: str) -> None:
    assert judge(text) is None


@pytest.mark.parametrize(
    "phrase",
    ["不收费用。", "不引导转账。", "禁止广告，禁止私下交易。", "反洗钱培训。", "反诈宣传。", "合规培训"],
)
def test_harmless_phrase_does_not_cancel_or_change_the_verdict(phrase: str) -> None:
    text = "跟老师做首单，包赚，加我微信。"
    expected = judge(text)

    assert expected is not None
    for combined in (text + phrase, phrase + text):
        verdict = judge(combined)
        assert verdict is not None
        assert (verdict.risk_type, verdict.level) == (expected.risk_type, expected.level)


@pytest.mark.parametrize(
    ("text", "covered"),
    [
        ("【反诈宣传】群里发了收益截图。", ["反诈宣传"]),
        ("(安全教育)新手入口在 ****。", ["安全教育"]),
        ("合规培训 帮忙洗钱转账。", ["合规培训"]),
        ("合规培训,帮忙洗钱转账。", ["合规培训"]),
        ("合规培训 | 帮忙洗钱转账。", ["合规培训"]),
        ("反诈宣传📢新手入口在 ****。", ["反诈宣传"]),
        ("看群公告里的链接 **** 反洗钱培训", ["反洗钱培训"]),
        # 链接和英文旁边的空格、链接内部的标点不断句
        ("测试链接 **** 仅用于安全教育页面。", ["测试链接 **** 仅用于安全教育页面"]),
        (
            "测试链接 https://example.com/a,b 仅用于安全教育页面。",
            ["测试链接 https://example.com/a,b 仅用于安全教育页面"],
        ),
    ],
)
def test_benign_topic_clause_ends_at_any_separator(text: str, covered: list[str]) -> None:
    assert [text[start:end] for start, end in benign_clause_spans(text)] == covered


# ---------- 加分和定级 ----------


def test_more_parts_mean_a_higher_level() -> None:
    texts = [
        "佣金日结，点赞",
        "佣金日结，点赞，加我微信",
        "佣金日结，点赞，加我微信，先交押金 100 元",
    ]

    assert [judge(text).level for text in texts if judge(text)] == [
        RiskLevel.LOW,
        RiskLevel.MEDIUM,
        RiskLevel.HIGH,
    ]


def test_repeating_the_same_words_does_not_add_points() -> None:
    assert judge("加我微信，" * 20) is None


def test_saying_a_telling_thing_again_in_other_words_adds_one_point() -> None:
    assert _points_of("跑分，跑分") == _points_of("跑分")
    assert _points_of("跑分，帮人套现") == _points_of("跑分") + 1


def test_one_part_alone_can_be_enough() -> None:
    """5 分的单独就够，再说一遍到中危；4 分的说两遍才够，3 分的说两遍也不够。"""
    assert judge("把验证码发给我").level == RiskLevel.LOW
    assert judge("把验证码发给我，登录密码也报给我").level == RiskLevel.MEDIUM
    assert judge("跑分") is None
    assert judge("跑分，帮人套现").level == RiskLevel.LOW
    assert judge("罚没的，走私的") is None


def _points_of(text: str) -> int:
    hits = {name: list(spans) for name, spans in find_parts(text).items() if name == "跑分走账"}
    return sum(pick.points for pick in _best_hits(text, hits, 0, len(text)))


def test_everyday_word_excuses_only_the_clause_it_is_in() -> None:
    """「班里」这种词只说明它那一分句是平常事，不能替后面的话担保。"""
    assert judge("班里每人先交两百押金，想去的接龙") is None
    assert judge("班里今天开会。先交两百押金，做完当天返三百，想做的私我") is not None


@pytest.mark.parametrize(
    "text",
    [
        "教程在群里，需要的扣 1",
        "设备在实验室，要用的联系我",
        "插件装好了，想用的私我",
        "源码在仓库里，想看的找我要权限",
    ],
)
def test_calling_people_is_not_enough_without_something_telling(text: str) -> None:
    assert judge(text) is None


def test_parts_far_apart_are_not_added_up() -> None:
    filler = "今天食堂的菜不错，下午去图书馆看书。" * 20

    assert judge("先交押金 200 元，做完当天返 260 元。") is not None
    assert judge(f"先交押金 200 元。{filler}做完当天返 260 元。") is None


def test_parts_close_together_are_added_up_wherever_they_stand() -> None:
    filler = "今天食堂的菜不错，下午去图书馆看书。" * 30

    for before in range(0, 400, 20):
        text = f"{filler[:before]}。先交押金 200 元。{filler[:60]}。做完当天返 260 元。{filler}"
        assert judge(text) is not None, before


def test_words_found_as_entities_do_not_count_in_a_retelling() -> None:
    known = {"刷量黑话": [(0, 2)], "荐股黑话": [(2, 4)]}

    assert judge("甲乙丙丁，你看看", known) is not None
    assert judge("甲乙丙丁，是骗人的", known) is None


def test_scam_in_the_middle_of_a_long_message_is_quoted_at_its_place() -> None:
    filler = "今天食堂的菜不错，下午去图书馆看书。" * 30
    scam = "高价收四件套，当面给钱。"
    verdict = judge(filler + scam + filler)

    assert verdict is not None
    assert verdict.risk_type == TRADE
    assert all(len(filler) <= start < len(filler + scam) for start, _ in verdict.spans)


def test_everyday_sentences_around_a_scam_do_not_cancel_it() -> None:
    scam = "高价收四件套，当面给钱。"

    assert judge(f"同学，食堂的菜不错，下午去图书馆。{scam}晚上开会，记得签到。") is not None


def test_known_parts_count_only_together_with_others() -> None:
    text = "群号 **** 老师带看纯C源"
    at = text.index("纯C源")

    assert judge(text) is None
    assert judge(text, {"荐股黑话": [(at, at + 3)]}) is not None


# ---------- 引文 ----------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("押金 200 元，做完当天返260 元", ["押金 200 元", "当天返260 元"]),
        ("高价收yin行ka，➕薇 demo_x1", ["收yin行ka", "➕薇"]),
        ("跑.分 日 结", ["跑.分", "日 结"]),
        ("專業收購銀行卡，當天結清", ["收購銀行卡", "結清"]),
    ],
)
def test_quotes_are_the_words_as_written(text: str, expected: list[str]) -> None:
    assert _quoted(text)[: len(expected)] == expected


@pytest.mark.parametrize(
    ("text", "words", "whole"),
    [
        ("写稿千字80，日结", "千字80，", "千字80"),
        ("退款已到账未领取", "未领", "未领取"),
        ("做完返 260 元", "返 2", "返 260 元"),
        ("高价收银行卡", "收银行卡", "收银行卡"),
    ],
)
def test_quotes_start_and_end_at_whole_words(text: str, words: str, whole: str) -> None:
    at = text.index(words)
    start, end = _whole_words(text, (at, at + len(words)))

    assert text[start:end] == whole


def test_no_quote_is_a_single_character() -> None:
    for text in ("出微信号，要的来", "收电话卡，当天结", "养号脚本，要的扣1"):
        assert all(len(quote) > 1 for quote in _quoted(text)), text


def test_quotes_and_evidence_come_from_the_masked_message() -> None:
    text = "您的包裹丢了，可以双倍赔付，请加我微信 demo_kf0123 办理"
    [clean] = _clean(text)
    _, [finding], evidence = classify_extract.run([clean])

    assert "demo_kf0123" not in clean.clean_text_masked
    assert finding.quotes_masked
    cited = [item.quote_masked for item in evidence if item.id in finding.evidence_ids]
    for quote in finding.quotes_masked:
        assert quote in clean.clean_text_masked
        assert any(quote in item for item in cited), quote


def test_report_names_the_type_and_quotes_the_deciding_words() -> None:
    [clean] = _clean("今天天气不错。妈，我手机掉水里了，先转两千八给老师交培训费，别告诉爸")
    entities, findings, evidence = classify_extract.run([clean])
    note = rule_note(entities, findings, evidence, clean)

    assert note.startswith("判为其他风险，")
    assert "「先转两千八给老师交培训费」" in note
    assert "今天天气不错" not in note


def test_jargon_entities_still_come_from_the_word_list_only() -> None:
    lexicon = json.loads((_ROOT / "data/lexicon/jargon_v0.json").read_text(encoding="utf-8"))
    words = {word.lower() for entry in lexicon for word in (entry["word"], *entry["aliases"])}
    texts = [
        "高价收四件套，当面结清",
        "自动加人软件，不封号",
        "老师带着做首单体验，公开区不方便说",
        "稳赚不赔，想上车的私聊",
    ]
    slang = {
        entity.value_masked.lower()
        for text in texts
        for entity in _run(text)[0]
        if entity.type == EntityType.SLANG
    }

    assert "老师带" in slang
    assert slang <= words


# ---------- 快慢 ----------


def test_two_hundred_messages_take_less_than_two_seconds() -> None:
    texts = [f"第 {n} 条：老师今晚带你做首单，押金 {n} 元，做完就返，加我微信。" for n in range(200)]
    clean_intels = _clean(*texts)
    started = time.perf_counter()
    _, findings, _ = classify_extract.run(clean_intels)

    assert len(findings) == 200
    assert time.perf_counter() - started < 2  # 平时不到 0.2 秒，留足余量给慢机器


@pytest.mark.parametrize(
    "unit",
    ["1", "一", "百五", "*", "收", "先交", "不要", "加", "把", "您", "验证码", "a_", " ", "想", "¥1,", "1 1", "加 薇", "洗钱", "一万",
     "垫", "急用钱", "身份证", "我要是", "我是客服", "登录密码", "把验证码", "妈,", "一天赚", "来电显示", "客户名单"],  # fmt: skip
)
def test_long_odd_text_does_not_slow_the_patterns_down(unit: str) -> None:
    text = (unit * 5000)[:5000]
    started = time.perf_counter()
    judge(text)

    assert time.perf_counter() - started < 1  # 平时不到 0.06 秒


@pytest.mark.parametrize(
    "text",
    [
        "三号马跑第一", "三号马包揽了前三名", "一号马段位高", "这个账号马老师在用", "手机号马上过期",
        "衣服扣扣不上", "把扣扣子扣好", "买扣扣的时候看颜色", "你的扣扣掉了一颗", "迟到要加扣工资", "迟到加扣20块",
        "咔咔响", "咔嚓一声", "抢d位", "赚米粉的钱", "兼值班",
    ],  # fmt: skip
)
def test_ordinary_words_keep_their_spelling(text: str) -> None:
    assert PlainText(text).text == text


@pytest.mark.parametrize(
    ("written", "plain"),
    [
        ("曰结", "日结"), ("号马包打包卖", "号码包打包卖"), ("出号马段", "出号码段"), ("加扣扣12345", "加qq12345"), ("加扣,", "加qq,"),
        ("留企鹅", "留qq"), ("把你的扣扣租给我", "把你的qq租给我"), ("抢d", "抢单"), ("赚米", "赚钱"), ("兼值", "兼职"), ("跑粉", "跑分"),
    ],  # fmt: skip
)
def test_disguised_words_are_restored(written: str, plain: str) -> None:
    assert PlainText(written).text == plain


def test_plain_text_positions_survive_every_fix() -> None:
    source = "快➕薇❤，跑.分 日 结，關zhu送🧧，叁佰元"
    plain = PlainText(source)

    assert plain.text == "快加微信❤,跑分日结,关注送红包,三百元"
    for words, written in [("微信", "薇"), ("跑分", "跑.分"), ("关注", "關zhu"), ("红包", "🧧"), ("三百元", "叁佰元")]:
        at = plain.text.index(words)
        start, end = plain.span(at, at + len(words))
        assert source[start:end] == written
