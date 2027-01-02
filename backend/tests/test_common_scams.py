"""几种常见骗局，和说法相近的平常话。例句都是编的。"""

from __future__ import annotations

import pytest

from backend.agents import classify_extract, compliance_clean
from contracts.enums import RiskLevel, RiskType
from contracts.models import RawIntelInternal, RiskFinding

JOB, TRADE, FRAUD = RiskType.JOB_SCAM, RiskType.ACCOUNT_TRADE, RiskType.FRAUD_TRAFFIC
TOOL, OTHER = RiskType.TOOL_TRADE, RiskType.OTHER
HIGH, MEDIUM, LOW = RiskLevel.HIGH, RiskLevel.MEDIUM, RiskLevel.LOW


def _finding(text: str) -> RiskFinding | None:
    clean_intels = compliance_clean.run(
        [
            RawIntelInternal(
                id="intel-test",
                content=text,
                source_type="simulated",
                created_at="2026-06-01T00:00:00Z",
                source_policy="allowed",
            )
        ]
    )
    return next(iter(classify_extract.run(clean_intels)[1]), None)


@pytest.mark.parametrize(
    ("text", "risk_type", "level"),
    [
        ("在家给短视频点赞，一单 5 元，当天结算，名额不多。", JOB, MEDIUM),
        ("招点赞员，不用经验，佣金日结，想做的私聊。", JOB, MEDIUM),
        ("手机抢单，每单 8 块，做满提现。", JOB, MEDIUM),
        ("您好，我是快递客服，您的包裹丢了，可以双倍赔付，请加我微信 demo_kf01 办理。", FRAUD, MEDIUM),
        ("订单质量有问题，平台给您理赔，请下载会议软件，打开屏幕共享。", FRAUD, MEDIUM),
        ("高价收四件套，当面结清。", TRADE, MEDIUM),
        ("长期收银行卡和手机卡，闲置的都要。", TRADE, MEDIUM),
        ("贷款 5 万当天放款，先交 500 元验证费。", FRAUD, MEDIUM),
        ("您的额度已批，卡号填错被冻结，要付解冻费才能下款。", FRAUD, HIGH),
        ("跑分项目，出收款码就行，日结。", TRADE, HIGH),
        ("招人跑分，交一点押金，每天返点。", TRADE, MEDIUM),
        ("二手显卡低价出，先款后货，不走平台。", OTHER, MEDIUM),
        ("演唱会票有，款到发货，加我微信 demo_tk02。", OTHER, MEDIUM),
        ("我们不是骗子，贷款先交验证费是规定。", FRAUD, MEDIUM),
        ("规避风控的办法在群文件，自动加人不封号。", TOOL, HIGH),
        ("来做洗钱，一小时 3000，请您先添加我 ****。", TRADE, MEDIUM),
    ],
)
def test_common_scam_is_found(text: str, risk_type: RiskType, level: RiskLevel) -> None:
    finding = _finding(text)

    assert finding is not None
    assert (finding.risk_type, finding.risk_level) == (risk_type, level)
    assert finding.evidence_ids
    assert finding.quotes_masked


@pytest.mark.parametrize(
    "text",
    [
        "新手机跑分比上一代高两成，玩游戏不卡。",
        "麻烦给我朋友圈点赞，集满二十个换一杯奶茶。",
        "房贷的放款时间银行说要等到下个月。",
        "快递丢了，客服说已经登记，过两天给答复。",
        "办新银行卡要带身份证，周末也营业。",
        "供应商要求款到发货，合同已经发给采购。",
        "想买一套纯棉四件套，有没有推荐的牌子。",
        "财务收银行卡复印件，周五前交到前台。",
        "收到新银行卡了，密码单独寄。",
        "关注公众号下单，每单减 5 元。",
        "公积金贷款先交评估费，再去银行面签。",
        "扫二维码下载跑分软件，测一下平板。",
        "民警提醒：凡是贷款先交验证费的，都是诈骗。",
        "别信点赞兼职，一单 5 元都是先给甜头。",
        "出租银行卡违法，谨防上当。",
        "合规培训讲跑分和收款码的案例，下午两点开始。",
    ],
)
def test_everyday_talk_and_warnings_are_not(text: str) -> None:
    assert _finding(text) is None


# 行话、错别字、表情和省略很多的短句，每种骗法至少一条
@pytest.mark.parametrize(
    ("text", "risk_type"),
    [
        ("荐股群前七天不收钱，看准了再交会费", FRAUD),
        ("我姐夫给的消息，这票月底要拉，你先拿两千试试水", FRAUD),
        ("今晚八点开车，格局大的拿好仓位", FRAUD),
        ("手工穿珠子在家做，珠子先跟我们买，做好按串回收", JOB),
        ("招 💰 赞员，曰结，不押金，+V", JOB),
        ("号闲着也是闲着，租我用一礼拜给八十", TRADE),
        ("大一新生注意，校园卡不用的卖我，三十一张", TRADE),
        ("帮忙刷个脸，五十一次，两分钟的事", TRADE),
        ("我这有 U 要换现金，走一下你的卡，给两个点", TRADE),
        ("出 📱 墙，二十台起，带控制软件", TOOL),
        ("打出去显示本地座机号，想显示啥号都行", TOOL),
        ("把别人群里的成员一键导出来，含微信号", TOOL),
        ("代办大额信用卡，包下卡，先付资料费二百", FRAUD),
        ("您好，麻烦把刚才手机上收到的那串数字念一下", FRAUD),
        ("您的会员今日自动续费 899 元，如需取消请拨打 400-000-0000", FRAUD),
        ("孩子重病住院，好心人请直接转到我个人账户", OTHER),
        ("您的余额已锁定，需再充值同等金额才能解锁提现", OTHER),
        ("下周四六级有答案，考前一小时发，过了再付尾款", OTHER),
        ("毕业设计没时间弄的找我，查重不过全退", OTHER),
        ("刻公章，带编码，扫描能过", OTHER),
        ("去楼下取个包裹送到车站，一趟给两百，别打开", JOB),
        ("出租支付宝，一天一百五，不影响你自己用", TRADE),
        ("拉人进群，一个人头六块，满二十个结账", JOB),
        ("国家生育补贴开始发了，扫码进群登记领取", FRAUD),
        ("不用你懂，我喊买你就买，喊卖你就卖", FRAUD),
        ("仿站，一比一复制任何网站，当天交货", TOOL),
        ("自动采集商家电话微信的软件，按城市导出", TOOL),
        ("全国号段筛选，空号都剔了，一万条一百五", TOOL),
        ("外呼显示银行客服电话，接通率高", TOOL),
        ("群成员批量提取，不进群也能拿，月付五十", TOOL),
        ("尊敬的用户，您已开通视频包月 298 元，取消请致电 400-000-0000", FRAUD),
        ("论文降重交给我，三天出稿，不过退钱", OTHER),
        ("老铁们格局打开，今晚这票主力要干，跟不跟", FRAUD),
    ],
)
def test_less_common_ways_of_putting_it_are_found(text: str, risk_type: RiskType) -> None:
    finding = _finding(text)

    assert finding is not None
    assert finding.risk_type == risk_type


@pytest.mark.parametrize(
    "text",
    [
        "我妈喊我买菜，顺便买瓶酱油",
        "来电显示是座机，不知道是谁",
        "你论文写完了吗，我帮你看看格式",
        "学校门口能刻印章吗",
        "请假取消的话打个电话给我",
        "晚上八点开车出发，大家别迟到",
        "把好友列表导出来备份一下",
        "您本月套餐已自动续费 39 元，如需取消可在 App 内操作",
        "毕业设计找我导师签字了",
        "飞机周五早上八点起飞，行程在群公告",
    ],
)
def test_ordinary_sentences_with_the_same_words_are_not(text: str) -> None:
    assert _finding(text) is None
