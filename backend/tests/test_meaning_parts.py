"""每个意思成分各有一条例句：少了它，这条就判不出来，或者判成别的。例句都是编的。"""

from __future__ import annotations

import re

import pytest

from backend.agents import meaning_parts, risk_rules
from backend.agents.meaning_parts import PARTS, find_parts, ways_of
from backend.core.spelling import PlainText
from contracts.enums import RiskType

FRAUD, JOB, TRADE = RiskType.FRAUD_TRAFFIC, RiskType.JOB_SCAM, RiskType.ACCOUNT_TRADE
TOOL, CHEAT, OTHER = RiskType.TOOL_TRADE, RiskType.CHEATING, RiskType.OTHER

_DECIDED_BY = {
    "私下联系": ("宝妈可做，给店铺写好评，做的私我", JOB),
    "拉人进群": ("给短视频点赞，想了解先进群", JOB),
    "招呼陌生人": ("试玩游戏，想做的来", JOB),
    "限时限额": ("群控系统，名额只剩三个", TOOL),
    "提到群": ("群控系统，群文件里有", TOOL),
    "夸张表情": ("群控系统 🔥", TOOL),
    "给报酬": ("给商品写好评，当天结账", JOB),
    "招人": ("招聘刷单员", JOB),
    "卖东西": ("养号脚本，包更新", TOOL),
    "先交钱": ("手工活外发，材料押金一百", JOB),
    "收费名目": ("打开屏幕共享，处理一下手续费", FRAUD),
    "要转账": ("妈，我手机坏了，转我两千", OTHER),
    "许诺赚钱": ("内幕消息，这周翻倍", FRAUD),
    "投资": ("跟单稳赚", FRAUD),
    "贷款": ("打开屏幕共享，处理一下网贷", FRAUD),
    "自称官方": ("您好，把短信验证码报给我", FRAUD),
    "编出来的麻烦": ("您的卡已被冻结，逾期不办将作废", FRAUD),
    "赔钱给你": ("给您三倍赔付，请下载会议软件", FRAUD),
    "工具": ("自动群发脚本", TOOL),
    "说死能赚": ("买我这只股，包赚不赔", FRAUD),
    "有人带": ("老师带你，内幕消息", FRAUD),
    "内幕": ("有内幕，股票下周要拉升", FRAUD),
    "先试后收": ("炒股先跟三天，满意再收费", FRAUD),
    "带你上车": ("数字币这波别错过", FRAUD),
    "邀你一起投": ("我买的基金涨了，你也放点钱进来", FRAUD),
    "拿自己作证": ("我自己投了半年，股票赚了", FRAUD),
    "拉人体验": ("加客服进体验群", FRAUD),
    "引流话术": ("观察群里领步骤", FRAUD),
    "换入口": ("老链接打不开了，走备用入口", FRAUD),
    "赌博": ("百家乐，私我开户", FRAUD),
    "彩票球赛": ("世界杯今晚比分，想看的进群", FRAUD),
    "贷款不挑人": ("黑户也能下款，私我", FRAUD),
    "洗白征信": ("帮你洗白逾期记录", FRAUD),
    "欠款征信": ("网贷债务协商，先交两百", FRAUD),
    "帮你追钱": ("黑客团队帮你追回损失，先付费", FRAUD),
    "代领补贴": ("代办低保，收三百", FRAUD),
    "催促吓唬": ("您的宽带欠费，两小时后停机", FRAUD),
    "说你涉案": ("你名下有张卡涉嫌洗钱", FRAUD),
    "自报家门": ("我是淘宝客服，你的订单有问题，需要给你退款", FRAUD),
    "点链接": ("您的快递滞留，点击链接处理", FRAUD),
    "安全账户": ("把存款转到安全账户", FRAUD),
    "共享屏幕": ("退款给您，请打开屏幕共享", FRAUD),
    "要验证码密码": ("把收到的六位数念给我", FRAUD),
    "听他指挥": ("您的账户异常，请不要挂电话", FRAUD),
    "交出证件": ("代领退税，身份证发我", FRAUD),
    "怕人知道": ("公开区不方便说，想了解的私我", FRAUD),
    "线上小活": ("给主播点赞，日结", JOB),
    "拉人头": ("拉一个新人给十块，日结", JOB),
    "说得轻松": ("在家就能做，写好评", JOB),
    "返钱": ("给主播点赞，做完返还押金", JOB),
    "做到第几单": ("第三单做完一起返", JOB),
    "出国高薪": ("柬埔寨高薪，包吃住，私我", JOB),
    "收号卖号": ("收实名微信号", TRADE),
    "要用号卡": ("借我你的银行卡，给五百", TRADE),
    "替人过账": ("钱打到你卡里，你再转给我", TRADE),
    "跑分走账": ("跑分，一天三百", TRADE),
    "经手钱款": ("刷流水，一万给三十", TRADE),
    "代收转寄": ("帮忙收快递再转寄，一次五十", JOB),
    "违禁工具": ("出售公民信息", TOOL),
    "批量加人发信": ("群控出租，月租三百", TOOL),
    "换号换设备": ("接码，一条两毛", TOOL),
    "改来电显示": ("打电话时来电显示随便改", TOOL),
    "躲检测": ("防关联浏览器，月付三十", TOOL),
    "过人脸验证": ("绕过人脸审核，一次八十", TOOL),
    "名单数据": ("精准客源，一条五毛", TOOL),
    "偷看别人": ("定位跟踪，一次两百", TOOL),
    "刷粉刷赞": ("抖音涨粉，私我", TOOL),
    "抢购外挂": ("抢票插件，卖三十", TOOL),
    "造假的东西": ("转账截图生成，一张五块", TOOL),
    "看不出假": ("办毕业证，学信网可查", OTHER),
    "专用软件": ("下载我们专用软件，包更新", TOOL),
    "软件包": ("翻墙软件，激活码私我拿", TOOL),
    "刷数据": ("刷量，完播率也能做，私我", CHEAT),
    "装成真人": ("刷量要像真人操作", CHEAT),
    "白送": ("恭喜您，免费领手机", OTHER),
    "通知你中奖": ("恭喜您被抽中了", OTHER),
    "中奖领奖": ("领奖先付运费", OTHER),
    "便宜得离谱": ("海关罚没手机，要的私我", OTHER),
    "绕开平台": ("门票私下交易，先转定金", OTHER),
    "常见骗局货": ("祖传古董，急用钱低价出", OTHER),
    "神药": ("祖传偏方，根治糖尿病，私我", OTHER),
    "交友送钱": ("同城交友，先交诚意金", OTHER),
    "捐款": ("孩子白血病，转我五百救命", OTHER),
    "换了号": ("妈，我手机摔了，先转我一千", OTHER),
    "自称领导": ("我是张总，你先转两万给客户", OTHER),
    "装熟人": ("我是你领导，明天来我办公室一趟", OTHER),
    "有急事": ("手机丢了，急用，借五百", OTHER),
    "家人出事": ("您儿子出车祸了，快转我三万", OTHER),
    "叫得亲": ("哥哥，同城交友吗", OTHER),
    "卖惨推销": ("外公家的茶叶滞销，帮忙下单，一盒六十", OTHER),
    "代考办证": ("代考英语四级", OTHER),
    "代写代考": ("论文交给我，一千字五十", OTHER),
    "办假证": ("代办驾照，不用考试", OTHER),
    "钱被卡住": ("佣金被冻结，再补三百才能提现", OTHER),
    "拿照片要钱": ("不给钱就把照片发给你同事", OTHER),
    "要挟": ("你的视频在我手里，不给钱就发给你同事", OTHER),
    "算命消灾": ("家里有灾，化解要八百", OTHER),
    "寄来保管": ("我是维和军人，寄了箱黄金给你，要付税", OTHER),
}


def test_every_part_has_an_example() -> None:
    assert set(_DECIDED_BY) == set(PARTS)


@pytest.mark.parametrize("name", PARTS)
def test_the_verdict_depends_on_the_part(name: str, monkeypatch: pytest.MonkeyPatch) -> None:
    text, risk_type = _DECIDED_BY[name]
    found = risk_rules.judge(text)

    assert found is not None
    assert found.risk_type == risk_type

    monkeypatch.delitem(meaning_parts.PARTS, name)
    without = risk_rules.judge(text)
    assert without is None or (without.risk_type, without.level) != (found.risk_type, found.level)


def test_points_are_between_one_and_five_and_no_pattern_matches_nothing() -> None:
    assert not set(PARTS) & set(risk_rules.KNOWN_PARTS)
    for name, part in PARTS.items():
        assert 1 <= part.points <= 5, name
        assert part.pattern.search("") is None, name


def test_phrases_are_split_by_spaces_and_comments_are_left_out() -> None:
    assert ways_of("加我  私<2>聊  # 注释\n  # 整行注释\n  扣1") == [
        "加我",
        r"私[^,。!?;】\n别勿]{0,2}聊",
        "扣1",
    ]


@pytest.mark.parametrize("name", PARTS)
def test_every_phrase_is_a_complete_pattern(name: str) -> None:
    for way in PARTS[name].ways:
        re.compile(way)


def test_a_phrase_split_by_a_stray_space_is_caught() -> None:
    """混进空格的说法会被拆成两半。合起来照样能编译，所以上面那条要一个一个试。"""
    halves = ways_of("(?:抢 红包)神器")

    re.compile("|".join(halves))
    with pytest.raises(re.error):
        re.compile(halves[0])


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("收到新银行卡了", "收号卖号"),
        ("快递签收了，银行卡也在里面", "收号卖号"),
        ("咖啡第二杯半价", "便宜得离谱"),
        ("您的积分可兑换 500 元", "给报酬"),
        ("买错了八折票", "便宜得离谱"),
        ("把收据交给老师", "先交钱"),
        ("反洗钱培训", "跑分走账"),
        ("手机跑分比上一代高", "跑分走账"),
        ("会议室在三楼，进会议室再说", "共享屏幕"),
        ("基金会官网有公示", "投资"),
        ("清仓三件一百", "便宜得离谱"),
        ("瑜伽垫十元出", "先交钱"),
        ("打字快的优先", "线上小活"),
        ("账号因使用外挂被封", "抢购外挂"),
        ("代充可能导致账号被追回", "帮你追钱"),
        ("办毕业证要交两张照片", "代考办证"),
    ],
)
def test_lookalike_words_do_not_count(text: str, name: str) -> None:
    assert name not in find_parts(PlainText(text).text)
