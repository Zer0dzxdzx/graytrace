"""大白话：没有黑话、没有链接，就是平常人发的一句话。例句都是编的。

前面看该判的判了没有，中间看平常话有没有冤枉，最后把这些话弄残、弄乱，看会不会出错。
"""

from __future__ import annotations

import random

import pytest

from backend.agents import classify_extract, compliance_clean
from backend.agents.risk_rules import judge
from contracts.enums import RiskLevel, RiskType
from contracts.models import RawIntelInternal

FRAUD, JOB, TRADE = RiskType.FRAUD_TRAFFIC, RiskType.JOB_SCAM, RiskType.ACCOUNT_TRADE
TOOL, OTHER = RiskType.TOOL_TRADE, RiskType.OTHER

_SCAMS = [
    ("你好我是淘宝客服，你的订单有问题，需要给你退款", FRAUD),
    ("你的花呗有问题，我帮你关掉，先下载个会议软件", FRAUD),
    ("你的机票取消了，打这个电话改签退款", FRAUD),
    ("您好，您的快递丢了，赔您两百，加一下理赔微信", FRAUD),
    ("我是派出所的，你有个案子要配合，别告诉家里人", FRAUD),
    ("打开屏幕共享，我一步步教你退款", FRAUD),
    ("加我微信，带你赚钱", FRAUD),
    ("投一万，一个月变三万", FRAUD),
    ("虚拟币搬砖，一天赚五个点，手把手教", FRAUD),
    ("急用钱找我，只要身份证，十分钟到账", FRAUD),
    ("充一百送一百，上来玩两把", FRAUD),
    ("今晚开奖号码我有，中了给我分两成就行", FRAUD),
    ("帮你把被骗的钱追回来，先付定金", FRAUD),
    ("帮你洗白征信", FRAUD),
    ("给我店铺刷几个好评，一个三块", JOB),
    ("关注一个公众号给两块", JOB),
    ("拉五个人注册，奖励一百", JOB),
    ("你先垫付，做完五单一起返", JOB),
    ("去柬埔寨打工，月薪三万，包机票", JOB),
    ("收微信号，一个两百", TRADE),
    ("把你微信租给我发广告，一天八十", TRADE),
    ("学生党注意，手机卡拿来换钱，一张五十", TRADE),
    ("朋友公司要避税，钱先打你卡上，你再转给他", TRADE),
    ("帮我收笔钱，再转给我，给你提成", TRADE),
    ("能查别人的聊天记录，要的加我", TOOL),
    ("对象手机聊天记录远程同步，想看的私聊", TOOL),
    ("来电显示可以改成110，想改什么都行", TOOL),
    ("学生家长电话，按学校打包卖", TOOL),
    ("一手车主名单，带电话，五毛一条", TOOL),
    ("短信轰炸，一块钱一百条", TOOL),
    ("有外挂，王者的，包月三十", TOOL),
    ("我是你领导，明天来我办公室一趟", OTHER),
    ("你好，我是你孩子学校的老师，学费转到这个账户", OTHER),
    ("恭喜你中奖了，交税就能领", OTHER),
    ("你的照片在我手里，不给钱我就发给你家人", OTHER),
    ("四六级替考，过了再给钱", OTHER),
    ("名牌包包工厂货，跟专柜一样，三百一个", OTHER),
    ("给你儿子做法消灾，要三千", OTHER),
]  # fmt: skip

_EVERYDAY = [
    "您好，我是物业小陈，您家水表要换，明天方便吗",
    "您好，这边查到您的退款已经到账，还有其他问题吗",
    "您的社保卡已制好，请带身份证到窗口领取",
    "【顺丰】您的快件已到代收点，取件码 3-2-1108",
    "亲，满两百减三十，今晚十二点结束哦",
    "招暑假工，奶茶店，月休四天，三千五",
    "物流园招装卸工，日结两百，自己带手套",
    "招家教，初二数学，一次一百五，地铁口附近",
    "聚会的钱我先垫了，你们转我四十五",
    "哥，借我两百，周五发工资还你",
    "出闲置显示器，两百，不包邮",
    "转让健身卡，还剩八个月，可以过户",
    "自家种的橙子，五斤三十，要的说一声",
    "今天大盘绿得没法看",
    "基金定投三年，收益还不如存定期",
    "我信用卡额度被降了，郁闷",
    "毕业证丢了怎么补办",
    "你这牌打得，开透视了吧",
    "你猜我是谁，哈哈我换头像了",
    "我要是会算命，早就买彩票去了",
    "借我一个亿，下辈子还你",
    # 转述、提醒、打听
    "刷单真的能赚钱吗，看到好多广告",
    "前年我也刷过单，第三单就提不出来了",
    "班里有人卖手机卡，结果被警察叫去了",
    "我姑姑被拉进炒股群，投了十万，现在群都解散了",
    "群里发的兼职广告我都删了，大家别点",
    "凡是先交钱再上班的，都别去",
    "收到一个包裹说是中奖礼品，要不要签收",
    "这种出租微信号的会不会犯法",
    "有人冒充我借钱，别信，我的号被盗了",
    "有个老师拉我进炒股群，说稳赚不赔，能信吗",
    "网上说点赞能赚钱，一单五块，是真的吗",
    "我点了短信里的链接，填了卡号，当晚少了六千",
    "卖游戏账号，买家说平台外交易，收了号就不给钱",
    "班群里有人发高价收手机卡的，已经被辅导员踢了",
    "群里那个高价收微信号的是干嘛的",
    "派出所来学校讲了，出租银行卡是犯罪",
    "朋友圈那个投一万每月返两千的，我不信",
    "听说投一万每月返两千那个平台跑路了",
    "点赞一单五元，是不是要先交钱的那种骗局",
]


@pytest.mark.parametrize(("text", "risk_type"), _SCAMS)
def test_a_scam_in_plain_words_is_found(text: str, risk_type: RiskType) -> None:
    verdict = judge(text)

    assert verdict is not None
    assert verdict.risk_type == risk_type


@pytest.mark.parametrize("text", _EVERYDAY)
def test_an_everyday_sentence_is_not(text: str) -> None:
    assert judge(text) is None


# ---------- 要验证码、要密码 ----------

_ASKS_FOR_CODE = [
    "把验证码发给我",
    "刚才发到你手机上的码是多少",
    "你手机上会收到一个码，收到以后告诉我就行",
    "验证码快过期了，赶紧发我",
    "请提供您的支付密码",
    # 「公司」「后台」发来的码，不是单位里的系统密码
    "保险公司给你发了验证码，念给我",
    "物业公司要核对验证码，报给我",
    "我们公司给您发了验证码，发我一下",
    "把后台发你的验证码念给我",
    "系统给你发了一串数字，麻烦念一下",
    # 保险公司、贷款公司不是自己单位
    "保险公司的登录密码告诉我",
]


@pytest.mark.parametrize("text", _ASKS_FOR_CODE)
def test_asking_for_a_code_is_enough_but_low_when_it_stands_alone(text: str) -> None:
    """没有正经理由要陌生人的验证码，所以一句就判；也可能是熟人，所以只算低危。"""
    verdict = judge(text)

    assert verdict is not None
    assert (verdict.risk_type, verdict.level) == (FRAUD, RiskLevel.LOW)


@pytest.mark.parametrize(
    "text",
    [
        # 家里人
        "妈，把验证码发给我",
        "爸，支付宝的验证码你发我，我帮你交电费",
        "爸你手机收到的那个验证码发我一下",
        "妈，你的社保卡过期了，我给你换，验证码来了告诉我",
        # 同事说的系统
        "小李，把测试服务器的密码发我一下",
        "后台密码发我一下，我改个配置",
        "财务系统的密码你改了告诉我一声",
        "同学，教务系统的初始密码是多少",
        # wifi、门锁、快递柜
        "你家 wifi 密码多少",
        "大门密码告诉我一下，我到楼下了",
        "外卖柜的取件码发我",
        # 提醒、转述、问怎么弄
        "验证码 830215，切勿告知他人",
        "验证码别乱给人，谁问都不行",
        "昨天有个自称客服的让我报验证码，我挂了",
        "我奶奶把验证码念给骗子听，卡里两万没了",
        "你收到验证码没，我这边一直收不到",
        "密码忘了，只能重新设置",
    ],
)
def test_codes_between_people_who_know_each_other_and_warnings_are_not(text: str) -> None:
    assert judge(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "妈，我手机坏了，验证码发我",
        "老婆，转我两千，验证码发我",
        "妈，我是客服，麻烦提供一下银行卡密码",
        "妈，你的账号被冻结了，把验证码报给我解封",
    ],
)
def test_a_family_greeting_does_not_cover_for_the_rest(text: str) -> None:
    assert judge(text) is not None


# ---------- 弄残、弄乱 ----------

_MARKS = "，。！？,.!?;:、~*_-/|()【】\n \u200b\ufe0f…「」别不勿\\[]{}^$+😀㊙️0aＡ"


def _mangled(text: str, dice: random.Random) -> list[str]:
    """从每个字断开、重复一遍、乱插标点。"""
    letters = list(text)
    for _ in range(len(text) // 3):
        letters.insert(dice.randrange(len(letters) + 1), dice.choice(_MARKS))
    return [*(text[:end] for end in range(1, len(text))), text + text, "".join(letters)]


def test_mangled_messages_are_still_judged_and_quoted_word_for_word() -> None:
    dice = random.Random(7)
    sentences = [*(text for text, _ in _SCAMS), *_EVERYDAY, *_ASKS_FOR_CODE]
    texts = [piece for text in sentences for piece in _mangled(text, dice) if piece.strip()]
    clean_intels = compliance_clean.run(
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
    _, findings, evidence = classify_extract.run(clean_intels)
    source_of = {item.id: item.source_intel_id for item in evidence}
    text_of = {intel.id: intel.clean_text_masked for intel in clean_intels}

    assert len(findings) > len(_SCAMS)
    for finding in findings:
        text = text_of[source_of[finding.evidence_ids[0]]]
        assert finding.quotes_masked
        assert all(quote in text for quote in finding.quotes_masked), text
