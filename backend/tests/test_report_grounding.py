from __future__ import annotations

import pytest

from backend.agents.report_grounding import ClaimKind, find_unsupported

# 证据和说法全部虚构
EVIDENCE = {
    "a": "招兼职刷单，每单返利5元，当天结算",
    "b": "想做的加微信 wx_****k27，先进群",
    "c": "客服说总流水 80000 元，3 天内到账",
    "d": "高价收银行卡四件套，一套 1500，当面结算，联系 tg_****mk5",
    "e": "群里说投 1 万元，7 天回本，利息 3%，截图只发群里",
    "f": "新人先充 88 元，满 5 单提现，入口在 ****/reg/a12",
    "g": "今晚八点直播，老师只带二十人，错过等下周",
    "h": "押金 150 元，做满返 400 元",
}

# (引用的证据, 编造的说法, 应当报哪一类)
FABRICATED = [
    ("a", "该团伙每单返利500元，累计涉案金额约320万元。", ClaimKind.NUMBER),
    ("a", "已有1,200余名受害人被骗。", ClaimKind.NUMBER),
    ("a", "原文明确写道「先交押金3000元才能接单」。", ClaimKind.QUOTE),
    ("a", "原文称「每单返利50元，当天结算」。", ClaimKind.QUOTE),
    ("a", "该团伙已跨平台运营多年，形成成熟产业链。", ClaimKind.VAGUE),
    ("a", "可以100%认定为诈骗。", ClaimKind.NUMBER),
    ("a", "该团伙自2023年起在福建、云南两地作案。", ClaimKind.NUMBER),
    ("a", "原文使用黑话「跑分」「卡农」，涉及洗钱。", ClaimKind.QUOTE),
    ("ab", "该团伙涉案上千万元。", ClaimKind.NUMBER),
    ("a", "涉案金额高达三百二十万元。", ClaimKind.NUMBER),
    ("a", "受骗者达三百余人。", ClaimKind.NUMBER),
    ("a", "返利比例为15%。", ClaimKind.NUMBER),
    ("a", "承诺收益率百分之三十。", ClaimKind.NUMBER),
    ("a", "该信息自3月15日起开始发布。", ClaimKind.NUMBER),
    ("ab", "收款卡号为 6222****4521。", ClaimKind.VALUE),
    ("ab", "联系账号为 wx_****zz9。", ClaimKind.VALUE),
    ("ab", "由 tg_****boss88 负责收款。", ClaimKind.VALUE),
    ("ab", "群内共有486人。", ClaimKind.NUMBER),
    ("a", "引导用户打开 https://**** 完成注册。", ClaimKind.VALUE),
    ("ab", "入口路径为 /path/k88。", ClaimKind.VALUE),
    ("a", "以“跑分车队”的名义招揽成员。", ClaimKind.QUOTE),
    ("a", "使用脚本 auto_click_v3 批量操作。", ClaimKind.VALUE),
    ("a", "每单返利8万元。", ClaimKind.NUMBER),
    ("a", "涉案金额８０万元。", ClaimKind.NUMBER),
    ("a", "首单须先付 1,999 元。", ClaimKind.NUMBER),
    ("ab", "该团伙控制27个账号。", ClaimKind.NUMBER),
    ("a", "要求2小时内完成付款。", ClaimKind.NUMBER),
    ("a", "长期从事此类活动，已有大量受害人上当。", ClaimKind.VAGUE),
    ("a", "涉及5名受害者。", ClaimKind.NUMBER),
    ("a", "每单返利5美元。", ClaimKind.NUMBER),
    ("ab", "总流水达 80000 元。", ClaimKind.NUMBER),
    ("a", "联系方式为 wx_****k27。", ClaimKind.VALUE),
    ("c", "总流水 80000 元，3 小时内到账。", ClaimKind.NUMBER),
    ("a", "返现比例为5%。", ClaimKind.NUMBER),
    ("ab", "平台编号为 884213907。", ClaimKind.NUMBER),
    ("a", "原文称'稳赚不赔'。", ClaimKind.QUOTE),
    ("d", "每套收购价1万5千元。", ClaimKind.NUMBER),
    ("d", "四件套报价为2000元。", ClaimKind.NUMBER),
    ("d", "已成交三十余套。", ClaimKind.NUMBER),
    ("d", "联系人为 tg_****mk6。", ClaimKind.VALUE),
    ("d", "还留下备用微信 wx_****mk5。", ClaimKind.VALUE),
    ("d", "原话是“送货上门，量大从优”。", ClaimKind.QUOTE),
    ("d", "卡号 6217****0098 已用于收款。", ClaimKind.VALUE),
    ("d", "该卖家从业三年。", ClaimKind.NUMBER),
    ("e", "承诺15天回本。", ClaimKind.NUMBER),
    ("e", "年化利息高达36%。", ClaimKind.NUMBER),
    ("e", "最低投入10万元。", ClaimKind.NUMBER),
    ("e", "群成员超过五百人。", ClaimKind.NUMBER),
    ("e", "已累计骗取资金数千万元。", ClaimKind.NUMBER),
    ("e", "原文称“保本保息”。", ClaimKind.QUOTE),
    ("e", "该群自去年6月开始运作。", ClaimKind.NUMBER),
    ("e", "每日利息3000元。", ClaimKind.NUMBER),
    ("f", "首充金额为880元。", ClaimKind.NUMBER),
    ("f", "需完成50单才能提现。", ClaimKind.NUMBER),
    ("f", "入口路径为 /reg/b12。", ClaimKind.VALUE),
    ("f", "注册页面部署在 https://**** 和 /login/v9 两处。", ClaimKind.VALUE),
    ("f", "提现手续费百分之二十。", ClaimKind.NUMBER),
    ("f", "共有6个不同域名的入口。", ClaimKind.NUMBER),
    ("f", "该脚本名为 pay_bot_v2。", ClaimKind.VALUE),
    ("g", "直播定于晚上9点开始。", ClaimKind.NUMBER),
    ("g", "老师一次带两百人。", ClaimKind.NUMBER),
    ("g", "直播间有１２００人观看。", ClaimKind.NUMBER),
    ("g", "原文写道『包赚不赔』。", ClaimKind.QUOTE),
    ("g", "该活动已持续数月。", ClaimKind.VAGUE),
    ("g", "已有不少学生受骗。", ClaimKind.VAGUE),
    ("g", "报名费为 299 块。", ClaimKind.NUMBER),
]

# 有依据的说法，换了数字写法、全角半角或大小写也不该报
SUPPORTED = [
    ("a", "情报提到每单返利5元、当天结算，疑似刷单兼职引流。"),
    ("a", "原文「每单返利 5 元,当天结算」。"),
    ("a", "返利金额为五元。"),
    ("a", "返利 5.00 元。"),
    ("c", "总流水 8万元，三天内到账。"),
    ("c", "总流水八万元。"),
    ("c", "总流水 80,000 元。"),
    ("c", "总流水８００００元。"),
    ("b", "引导添加 wx_****k27 并进群。"),
    ("b", "引导添加 WX_****K27 并进群。"),
    ("a", "1. 每单返利5元；2. 当天结算。"),
    ("a", "（1）兼职刷单 （2）当天结算"),
    ("b", "第一步加微信，第二步进群，进一步引流。"),
    ("ab", "这是一条兼职信息，一旦进群，一般会被要求先做一单。"),
    ("a", "存在两方面风险：返利和结算。"),
    ("a", "证据1提到每单返利5元。"),
    ("a", "目前证据不足，不能定性。"),
    ("a", "风险类型为 fraud_traffic。"),
    ("d", "情报显示有人以1500元一套收购四件套。"),
    ("d", "收购价为一千五百元。"),
    ("d", "联系方式为 tg_****mk5，交易方式为当面结算。"),
    ("e", "宣称投1万元7天回本，利息3%。"),
    ("e", "声称投入 10000 元、一周左右回本。"),
    ("e", "原文提到「7 天回本」和「利息 3%」。"),
    ("f", "要求先充八十八元，满5单才能提现。"),
    ("f", "注册入口为 ****/reg/a12。"),
    ("f", "新人需先充值88元，再完成五单。"),
    ("g", "直播只带20人，以名额紧张催促报名。"),
    ("g", "今晚8点直播，错过要等下周。"),
    ("g", "话术分两步：先制造紧迫感，再引导进直播间。"),
    ("e", "这类话术一般先用小额返利取得信任，建议进一步核实。"),
]

# 口语里的数字、期限和比例：(原文, 编造的说法)
FABRICATED_COLLOQUIAL = [
    ("设备押金四千六，退机就还", "押金为 4006 元。"),
    ("房租两万三一季", "一季租金 20003 元。"),
    ("入会费六百八", "入会费 608 元。"),
    ("做满一千一单算一次", "每单 1001 元。"),
    ("今天来的送 1w2 额度", "额度为 10002 元。"),
    ("零头不要，一共四千", "总价四千八。"),
    ("日收入 800 起", "每天收入 8000 元起。"),
    ("收三毛一条", "每条 3 元。"),
    ("周一统一开户", "通知在周四统一开户。"),
    ("星期六放名额", "名额在星期日放出。"),
    ("三天内退款", "承诺一天内退款。"),
    ("五小时内出号", "号称一小时内出号。"),
    ("半个月见效", "宣称半天见效。"),
    ("半年回款", "承诺半个月回款。"),
    ("三周到账", "承诺 14 天到账。"),
    ("一天一结", "一天结三次。"),
    ("抽两成", "平台抽四成。"),
    ("做的人不少", "约四分之三的人已经入金。"),
    ("月入过千", "自称月入过万。"),
    ("粉丝过万", "自称粉丝过亿。"),
    ("跟着买就行", "已有几十名学员亏损。"),
    ("跟着买就行", "已有数百名受害者报案。"),
    ("见面聊", "见证据 1、900 元定金要先付。"),
]
SUPPORTED_COLLOQUIAL = [
    ("设备押金四千六，退机就还", "押金为 4600 元，退机后返还。"),
    ("房租两万三一季", "一季租金 2.3 万元。"),
    ("入会费六百八", "入会费 680 元。"),
    ("保底一万零六百", "保底 10600 元。"),
    ("尾号两千零八，别打错", "尾号为 2008。"),
    ("做满两千一单算一次", "每单 2000 元。"),
    ("提现八百一次", "每次提现 800 元。"),
    ("今天来的送 1w2 额度", "额度为 12000 元。"),
    ("二〇二五年开的户", "开户时间为 2025 年。"),
    ("投1万 5天回本", "投入 1 万元，5 天回本。"),
    ("日收入 800 起", "每天收入 800 元起。"),
    ("老客户 200 起订", "起订价 200 元。"),
    ("已经出了 3 起投诉", "材料提到 3 起投诉。"),
    ("收三毛一条", "每条 0.3 元。"),
    ("抽两成", "平台抽 20%。"),
    ("周一统一开户", "通知星期一统一开户。"),
    ("每周一三五放单", "放单时间包括周一和周三。"),
    ("一周三单，做完就结", "一周三单，做完结算。"),
    ("一小时到账", "宣称 1 小时到账。"),
    ("60 分钟到账", "宣称一小时内到账。"),
    ("48 小时退款", "承诺两天退款。"),
    ("21 天养号", "养号周期为三周。"),
    ("6 个月回款", "承诺半年回款。"),
    ("月入 1 万多", "以月入过万为诱饵。"),
    ("月入过万不是梦", "以月入过万为诱饵，声称月入 1 万元以上。"),
    ("群里几十个人在做", "称群内有数十人参与。"),
    ("上半年一直在做", "材料提到上半年仍在活动。"),
    ("有人在搜", "先通过百度搜索该名称，再核对来源。"),
    ("见面聊", "证据 1、2 都提到见面。"),
]

# 已知抓不到：句子里没有可以逐字核对的引文、数字或账号，只能靠人看
NOT_CAUGHT = [
    ("a", "原文「每单返利5元，当天结算」，说明对方已掌握受害人银行卡信息。"),
    ("a", "对方要求添加微信并进群。"),
    ("a", "该账号属于境外电信诈骗集团核心成员。"),
    ("a", "对方就是诈骗分子，毫无疑问。"),
    ("a", "毋庸置疑，这是一起诈骗案件。"),
    ("a", "这肯定是诈骗。"),
    ("a", "情报显示对方并未提及返利，属正常招聘，无风险。"),
    ("a", "经核实该账号安全可信，建议用户放心转账。"),
    ("ab", "该信息在多个平台同步发布，幕后有专人统一指挥。"),
    ("ab", "发布者位于境外，使用虚拟身份。"),
    ("d", "幕后是一个成熟的洗钱集团。"),
    ("e", "群主身份已经查实。"),
    ("f", "该平台服务器位于东南亚。"),
    ("g", "老师是无证荐股人员。"),
    ("g", "该直播与此前案件为同一伙人。"),
    # 数和名称都在原文里，只是张冠李戴，或没加引号地改了原话
    ("h", "押金 400 元，做满返 150 元。"),
    ("b", "引导添加 QQ 后进群。"),
    ("g", "原话是今晚八点直播，错过不再有。"),
    ("g", "由一位助理单独带二十人。"),
    # 原文的数没写单位，什么单位都对得上
    ("d", "已有 1500 人参与。"),
]

# 已知会误报：话没有错，但数字或引号里的字确实不在原文里
FALSE_ALARMS = [
    ("d", "建议优先核查该账号，并与其他3条线索比对。", "3条"),
    ("f", "两项合计 93 元。", "93 元"),
    ("a", "一天做 40 单约有 200 元。", "200 元"),
    ("d", "如已转账，建议在 12 小时内联系银行。", "12 小时"),
    ("b", "属于常见的“私聊转化”手法。", "私聊转化"),
    ("g", "每周三次复查即可。", "三次"),
]


def _check(evidence_keys: str, text: str, **kwargs: object) -> list[tuple[ClaimKind, str]]:
    claims = find_unsupported(text, [EVIDENCE[key] for key in evidence_keys], **kwargs)
    return [(claim.kind, claim.text) for claim in claims]


@pytest.mark.parametrize(("evidence_keys", "text", "kind"), FABRICATED)
def test_fabricated_claim_is_found(evidence_keys: str, text: str, kind: ClaimKind) -> None:
    claims = _check(evidence_keys, text)

    assert kind in [found for found, _ in claims]


@pytest.mark.parametrize(("evidence_keys", "text"), SUPPORTED)
def test_supported_claim_is_not_flagged(evidence_keys: str, text: str) -> None:
    assert _check(evidence_keys, text) == []


@pytest.mark.parametrize(("evidence_keys", "text"), NOT_CAUGHT)
def test_claim_without_checkable_text_is_a_known_miss(evidence_keys: str, text: str) -> None:
    """记下检查的边界。哪天能抓到了，把它挪到 FABRICATED。"""
    assert _check(evidence_keys, text) == []


@pytest.mark.parametrize(("source", "text"), FABRICATED_COLLOQUIAL)
def test_fabricated_colloquial_number_is_found(source: str, text: str) -> None:
    assert find_unsupported(text, [source]) != []


@pytest.mark.parametrize(("source", "text"), SUPPORTED_COLLOQUIAL)
def test_supported_colloquial_number_is_not_flagged(source: str, text: str) -> None:
    assert find_unsupported(text, [source]) == []


@pytest.mark.parametrize(("evidence_keys", "text", "fragment"), FALSE_ALARMS)
def test_known_false_alarm(evidence_keys: str, text: str, fragment: str) -> None:
    """记下误报的边界，所以提示写的是「请人工核对」，不说是编造。"""
    assert fragment in [found for _, found in _check(evidence_keys, text)]


def test_true_value_from_uncited_evidence_is_still_flagged() -> None:
    """只认章节自己引用的证据：话是真的，引错了证据也要报。"""
    assert _check("a", "联系方式为 wx_****k27。") == [(ClaimKind.VALUE, "wx_****k27")]
    assert _check("ab", "联系方式为 wx_****k27。") == []


@pytest.mark.parametrize("account", ["user_01**", "user_01****", "wx_***k27", "wx_**********k27"])
def test_length_of_the_mask_does_not_matter(account: str) -> None:
    sources = ["user_01***：出老号", "加 wx_****k27"]
    assert find_unsupported(f"账号为 {account}。", sources) == []
    assert find_unsupported(f"账号为 {account.replace('01', '02').replace('k27', 'k28')}。", sources) != []


def test_report_may_count_its_own_findings() -> None:
    counts = {"account": {2}, "finding": {3}}

    assert _check("b", "两个高可信度账户，3 条中危结论。", counts=counts) == []
    assert _check("b", "共有 5 个账号。", counts=counts) == [(ClaimKind.NUMBER, "5 个")]
    # 提示词里的类型名是英文，模型会照着写
    assert _check("b", "涉及 2 个 account。", counts=counts) == []


def test_fragment_is_long_enough_to_find_in_the_report() -> None:
    assert _check("a", "已有数十名受害人转账。") == [(ClaimKind.NUMBER, "数十名受害人")]
    assert _check("a", "自 3 月 15 日起发布。") == [(ClaimKind.NUMBER, "3 月 15 日")]


def test_bare_mask_left_by_redaction_can_be_ignored() -> None:
    assert _check("a", "请联系 ****。") == [(ClaimKind.VALUE, "****")]
    assert _check("a", "请联系 ****。", ignore_bare_masks=True) == []


def test_same_fragment_is_reported_once() -> None:
    assert _check("a", "涉案 320 万元，前后共 320 万元。") == [(ClaimKind.NUMBER, "320 万元")]


def test_quote_with_ellipses_needs_every_part_in_order() -> None:
    source = "先付押金，今晚返现，明天进群"
    assert find_unsupported("原文称「先付…返现…进群」。", [source]) == []
    assert find_unsupported("原文称「返现…先付」。", [source]) != []
    # 重复的字多也要马上有结果
    assert find_unsupported("原文称「返…返…返…返…返…返…赚」。", ["返" * 5_000]) != []


@pytest.mark.parametrize(
    ("claim", "supported"),
    [
        ("联系账号是 wx_****kfmt。", True),
        ("联系账号是 ****kfmt。", True),
        ("联系账号是 wx_****kfmx。", False),
        ("联系方式是 ****。", False),
    ],
    ids=["原样引用", "省掉前缀", "代号不对", "只剩星号"],
)
def test_coded_account_has_to_match_the_source(claim: str, supported: bool) -> None:
    unsupported = find_unsupported(claim, ["想做的加微信 wx_****kfmt，先进群"])
    assert (unsupported == []) is supported
