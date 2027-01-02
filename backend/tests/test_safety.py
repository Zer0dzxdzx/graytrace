from __future__ import annotations

from time import perf_counter

import pytest

from backend.core.pseudonym import CodeBook, code_in
from backend.core.safety import (
    contains_unmasked_sensitive_value,
    mask_sensitive_text,
)


@pytest.mark.parametrize(
    "value",
    [
        "https://evil.example/path",
        "www.evil.example/path",
        "evil.example/path",
        "t.me/frauddesk",
        "telegram.me/frauddesk",
        "foo+tag@example.com",
        "+86 138 1234 1234",
        "+1 415 555 0199",
        "138-1234-1234",
        "010-12345678",
        "微信号：abc123",
        "VX: abc123",
        "QQ号: 12345678",
        "TG号: frauddesk",
        "telegram frauddesk",
        "账号 seller_live076",
        "@nb3344bot",
        "/qd@nb3344bot",
        "请您先添加我 Qnb3344bot",
        "请您先添加 alice12345",
        "添加 alice12345",
        "wx_rawabc",
        "群号:123456789",
        "加群123456789",
        {"result": {"text": '{"entities":[{"valueMasked":"13812341234"}]}'}},
    ],
)
def test_contains_unmasked_sensitive_value_rejects_contact_variants(value: object) -> None:
    assert contains_unmasked_sensitive_value(value)


@pytest.mark.parametrize(
    "value",
    [
        "https://****",
        "www.****",
        "138****1234",
        "+86 ****",
        "微信号：****",
        "VX: ****",
        "QQ号: ****",
        "TG号: ****",
        "wx_****abc",
        "tg_****014",
        "群号:****",
        {"result": {"text": '{"entities":[{"valueMasked":"wx_****abc"}]}'}},
    ],
)
def test_contains_unmasked_sensitive_value_allows_masked_values(value: object) -> None:
    assert not contains_unmasked_sensitive_value(value)


def test_contains_unmasked_sensitive_value_allows_runtime_evidence_ids() -> None:
    payload = {
        "result": {"text": "风险等级：高"},
        "evidence_ids": ["evidence-001"],
    }

    assert not contains_unmasked_sensitive_value(payload)


@pytest.mark.parametrize(
    ("raw_value", "forbidden_values"),
    [
        ("访问 https://evil.example/path", ["https://evil.example", "evil.example"]),
        ("访问 www.evil.example/path", ["www.evil.example", "evil.example"]),
        ("访问 evil.example/path", ["evil.example", "/path"]),
        ("联系 t.me/frauddesk", ["t.me", "frauddesk"]),
        ("邮箱 foo+tag@example.com", ["foo+tag", "example.com"]),
        ("电话 +86 138 1234 1234", ["138 1234 1234"]),
        ("微信号：abc123", ["abc123"]),
        ("账号 seller_live076", ["seller_live076"]),
        ("用户名 seller-live-076", ["seller-live-076"]),
        ("请您先添加我 @nb3344bot", ["@nb3344bot", "nb3344bot"]),
        ("请您先添加我 frauddesk", ["frauddesk"]),
        ("请您先添加 alice12345", ["alice12345"]),
        ("添加 alice12345", ["alice12345"]),
        ("联系 frauddesk", ["frauddesk"]),
        ("私信 frauddesk", ["frauddesk"]),
        ("对我发送 /qd@nb3344bot", ["/qd@nb3344bot", "nb3344bot"]),
        ("请您先添加我 Qnb3344bot", ["Qnb3344bot", "nb3344bot"]),
        ("请您先添加我 @foo-bar", ["@foo-bar", "foo-bar", "-bar"]),
        ("请您先添加我 @foo.bar", ["@foo.bar", "foo.bar", ".bar"]),
        ("请您先添加我 Qnb3344bot-extra", ["Qnb3344bot-extra", "nb3344bot", "-extra"]),
        (
            "请您先添加我 Qnb3344bot.extra-more",
            ["Qnb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        (
            "对我发送 /qd@nb3344bot.extra-more",
            ["/qd@nb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        (
            "OCR 账号 Qnb3344bot.extra-more",
            ["Qnb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        ("群号:123456789", ["123456789"]),
    ],
)
def test_mask_sensitive_text_removes_raw_contact_fragments(
    raw_value: str,
    forbidden_values: list[str],
) -> None:
    masked = mask_sensitive_text(raw_value)

    for forbidden_value in forbidden_values:
        assert forbidden_value not in masked


@pytest.mark.parametrize(
    ("masked_value", "expected_value"),
    [
        ("https://example.com/****", "https://****"),
        ("www.example.com/****", "****"),
        ("t.me/****", "****"),
        ("telegram.me/****", "****"),
        ("mail_****@example.com", "****"),
    ],
)
def test_mask_sensitive_text_removes_domain_from_partially_masked_values(
    masked_value: str,
    expected_value: str,
) -> None:
    assert mask_sensitive_text(masked_value) == expected_value


def test_mask_sensitive_text_removes_ocr_spaced_phone_fragments() -> None:
    masked = mask_sensitive_text("图片 OCR：联系 1 3 8 1 2 3 4 5 6 7 8")

    assert "1 3 8 1 2 3 4 5 6 7 8" not in masked
    assert masked == "图片 OCR：联系 ****"


def test_mask_sensitive_text_keeps_non_phone_spaced_number_sequence() -> None:
    value = "订单号 1 2 3 4 5 6 7 8 9 0 1"

    assert mask_sensitive_text(value) == value


def test_mask_sensitive_text_handles_long_mention_like_tokens_without_seconds_of_backtracking() -> None:
    token = "@" + ("a-" * 8000) + "a"

    started_at = perf_counter()
    masked = mask_sensitive_text(token)
    elapsed = perf_counter() - started_at

    assert elapsed < 0.5
    assert len(masked) < 256


@pytest.mark.parametrize(
    "text",
    [
        "a." * 20_000,
        "a-" * 20_000,
        "微信" + " " * 20_000 + "，",
        "客服" + "\n" * 20_000 + "，",
        "群" + " " * 20_000 + "，",
        "加v" + " " * 20_000 + "，",
        "卡号" + " " * 20_000 + "，",
        "https://" + "加" * 20_000,
        "t.me/" * 1_000 + "**",
        "wx" * 2_500,
        "一三" * 10_000,
        "138 " * 10_000,
        "微信 " + "a " * 10_000,
        "abc1" * 5_000 + " 加我微信",
    ],
    ids=["dots", "dashes", "label", "role", "group", "nickname", "card", "link-then-chinese", "links", "wx",
         "chinese-digits", "split-digits", "spaced-letters", "account-first"],
)
def test_long_text_is_masked_quickly(text: str) -> None:
    started_at = perf_counter()
    mask_sensitive_text(text)

    assert perf_counter() - started_at < 0.5


@pytest.mark.parametrize(
    ("text", "masked"),
    [
        ("张三 zhangsan@qq.com.cn 联系", "张三 **** 联系"),
        ("邮箱 name.sub+tag@mail.example.com。", "邮箱 ****。"),
        ("打开 a.b.c.example.com/x 领取", "打开 **** 领取"),
    ],
)
def test_emails_and_domains_are_masked_whole(text: str, masked: str) -> None:
    assert mask_sensitive_text(text) == masked


@pytest.mark.parametrize(
    ("text", "masked"),
    [
        ("电话138.0013.8000找老师", "电话****找老师"),
        ("手机（138）0013-8000。", "手机****。"),
        ("联系张老师（13800138000），谢谢", "联系张老师（****），谢谢"),
        ("打１３８００１３８０００", "打****"),
        ("想了解就加v ggy47ze5，今晚", "想了解就加v ****，今晚"),
        ("WeChat: d3y72e7", "WeChat: ****"),
        ("飞机 y5e1z60 在线", "飞机 **** 在线"),
        ("➕微 ax3xe3ad", "➕微 ****"),
        ("点xy.top/x9Kd 进", "点**** 进"),
        ("打开short.link:8080/p", "打开****"),
        ("飞机：FraudDesk 联系", "飞机：**** 联系"),
        ("加v zhangsan", "加v ****"),
        ("汇到 6222 0212 3456 7890 123 户名", "汇到 **** 户名"),
        ("卡号6222021234567890。", "卡号****。"),
        ("身份证11010519900307123X拍照", "身份证****拍照"),
        # 网址、邮箱后面紧跟着另一个联系方式，两个都要遮
        ("简历发hr@qq.com或hr-li@163.com", "简历发****或****"),
        ("邮箱abc@mail.example.com或电话177 7138 2341", "邮箱****或电话****"),
        ("下载地址abc.cn/app进群 445547889", "下载地址****进群 ****"),
        ("打开https://xy.top/a加微信 abc12345", "打开****加微信 ****"),
        ("官网xy.top/客服电话138 0013 8000", "官网****客服电话****"),
        ("官网https://xy.top/下载页/x?token=ab12", "官网****"),
        ("两种联系方式1.QQ：48213977", "两种联系方式1.QQ：****"),
        ("加wx：lisa888", "加wx：****"),
        ("加我V：lisa888", "加我V：****"),
        ("我的v：lisa888", "我的v：****"),
        ("QQ号码：12345678", "QQ号码：****"),
        ("微信（abc12345）", "微信（****）"),
        ("微信是abc12345", "微信是****"),
        ("微信号是abc12345，今晚", "微信号是****，今晚"),
        ("微信号是：abc12345", "微信号是：****"),
        ("微信ID：lisa_abc", "微信ID：****"),
        ("TG@frauddesk", "TG@****"),
        ("加q 123456789", "加q ****"),
        ("加q12345678", "加q****"),
        ("Q：123456789", "Q：****"),
        ("扣扣：12345678", "扣扣：****"),
        ("群号是445547889", "群号是****"),
        ("联系方式：1.QQ12345678 2.微信abc12345", "联系方式：1.QQ**** 2.微信****"),
        ("联系方式1.QQ12345678", "联系方式1.QQ****"),
        ("打开 88.app/x9Kd 下载", "打开 **** 下载"),
        ("打开58.com看看", "打开****看看"),
        ("打开51.la/abc", "打开****"),
        ("加我1.baidu.com", "加我1.****"),
        ("电话010-12345678", "电话****"),
        ("客服电话(010)12345678", "客服电话****"),
        ("电话0755-8123 4567", "电话****"),
        ("热线400-123-4567", "热线****"),
        ("加V：LY1314", "加V：****"),
        ("加微：XL8888", "加微：****"),
        ("WeChat：AB1234", "WeChat：****"),
        ("WeChat olivia2024", "WeChat ****"),
        # 没写是什么号，但跟在找人的词后面，又像个账号
        ("主管 hr_xiaoli02", "主管 ****"),
        ("安全员anquan007", "安全员****"),
        ("T: kefu_sms88", "T: ****"),
        ("➕ abc12345", "➕ ****"),
        ("卫星 abc12345", "卫星 ****"),
        ("裙号728451903", "裙号****"),
        ("群号：728 451 903", "群号：****"),
        ("裙号 000 1234 56，一共200人", "裙号 ****，一共200人"),
        ("群号 12345678 10 点开讲", "群号 **** 10 点开讲"),
        ("加V Lanlan520", "加V ****"),
        ("电报群t.me/+VaBcDeFgHiJkLmNo", "电报群****"),
        ("https://t.me/+quQtn8KSTYrOhtFP", "****"),
        ("https://evil.top/手机版/reg?code=778899", "****"),
        ("https://evil.top/联系我们/abc123?id=99887766", "****"),
        ("下载https://xy.top/a1注册后发给老师QQ 12345678", "下载****QQ ****"),
        ("链接https://xy.top/x1后打138 0013 8000", "链接****打****"),
        ("进https://xy.top/x1后打到卡号6222 0212 3456 7890 123", "进****卡号****"),
        ("打开evil.top?c=HHpSlx88", "打开****"),
        ("联系 zhangsan@company.com.cn", "联系 ****"),
        ("工行 9558 8012 3456 7890 123", "工行 ****"),
        ("建行4367421234567890123", "建行****"),
        ("卡号 7000 1234 5678 9012 345", "卡号 ****"),
        ("电话+86.138.0013.8000", "电话****"),
        ("1380013800013900139000", "****"),
        ("手机号1380013800012点后打", "手机号****12点后打"),
        ("快递员电话13800138000，单号 SF1368912345678", "快递员电话****，单号 SF1368912345678"),
        ("8613800138000", "****"),
        ("+86-138-0013-8000", "****"),
        ("微信同号13800138000", "微信同号****"),
        ("abc.zip/x", "****"),
        ("下载xy.top:8080/a", "下载****"),
        ("微信 1380013800", "微信 ****"),
        ("+V ggy47ze5 聊", "+V **** 聊"),
        ("加vZhang_San", "加v****"),
        ("WeChat：48213977", "WeChat：****"),
        ("加v 48213977", "加v ****"),
        ("官网xy.top/a加v abc12345", "官网****加v ****"),
        ("官网xy.top/a电话138 0013 8000", "官网****电话****"),
        ("官网xy.top/a手机138 0013 8000", "官网****手机****"),
        ("官网xy.top/a飞机 frauddesk8", "官网****飞机 ****"),
        ("飞机 b946-yh4z559", "飞机 ****"),
        ("加v-BN9544", "加v-****"),
        ("电报_knk88", "电报_****"),
        ("打开37.shop?c=W08bQ2（QQ：91931450）", "打开****（QQ：****）"),
        ("登录suj-nad.net/a的群 191928541", "登录****群 ****"),
        ("打开28.tk/#/reg?code=290995", "打开****"),
        ("工行:359603107962102381", "工行:****"),
        ("电话：178 6428 98282", "电话：****2"),
        ("邮箱 -foo@example.com", "邮箱 ****"),
        ("身份证 110105 19900307 123X", "身份证 ****"),
        ("薇：demo7788", "薇：****"),
        ("加威 demo7788", "加威 ****"),
        ("薇信 demo_7788", "薇信 ****"),
        ("威信：demo7788", "威信：****"),
        ("微 信：demo7788", "微 信：****"),
        ("Ｖ：demo7788", "Ｖ：****"),
        ("v❤：demo7788", "v❤：****"),
        ("绿泡泡 demo7788", "绿泡泡 ****"),
        ("demo7788 加我微信", "**** 加我微信"),
        ("微信号是 demo7788", "微信号是 ****"),
        ("微信 xiao mei 8899", "微信 ****"),
        ("微信 d e m o 7 7 8 8", "微信 ****"),
        ("微信：ｄｅｍｏ７７８８", "微信：****"),
        ("电报 Demo7788", "电报 ****"),
        ("QQ 一二三四五六七八", "QQ ****"),
        ("微信：zhang.wei_88", "微信：****"),
        # QQ 和群的别的叫法
        ("加扣 728451903", "加扣 ****"),
        ("加扣：728451903", "加扣：****"),
        ("扣：728451903", "扣：****"),
        ("企鹅 728451903", "企鹅 ****"),
        ("加企鹅728451903", "加企鹅****"),
        ("抠抠：728451903", "抠抠：****"),
        ("进裙 728451903", "进裙 ****"),
        ("加裙728451903", "加裙****"),
        ("裙：728451903", "裙：****"),
        ("进群 728 451 903", "进群 ****"),
        ("群号 七二八四五一九零三", "群号 ****"),
        ("qq 728 451 903", "qq ****"),
        ("官网xy.top/a加扣 728451903", "官网****加扣 ****"),
        # 后面另起的时间、人数和价钱不算在号里
        ("群号 728 451 903 8点开讲", "群号 **** 8点开讲"),
        ("群号 728 451 903 20人", "群号 **** 20人"),
        ("QQ 123456 200元", "QQ **** 200元"),
        # 「元旦」「元宵」的元不是钱；六位又不是整百的，多半是 QQ 号
        ("加q 123456元旦见", "加q ****元旦见"),
        ("加q 123456 元宵节见", "加q **** 元宵节见"),
        ("加q 654321 块钱一个", "加q **** 块钱一个"),
        ("卫星号：kefu_88", "卫星号：****"),
        ("加卫星号 kefu_88", "加卫星号 ****"),
        ("加卫星：kefuxiaoli", "加卫星：****"),
        ("加v是kefu88", "加v是****"),
        ("加扣（kefu88）", "加扣（****）"),
        ("加薇 728 451 903", "加薇 ****"),
        # 名字像手机、软件，但前面明写了微信、QQ、加我，说的就是账号
        ("微信：win10", "微信：****"),
        ("加微信 xiaomi1998，出四件套", "加微信 ****，出四件套"),
        ("QQ nova12", "QQ ****"),
        ("微信 nova12版主在", "微信 ****版主在"),
        ("加我 win1988", "加我 ****"),
        ("微信（java1999）", "微信（****）"),
        # 找人的词后面，年份更像出生那年的也是账号
        ("主管 xiaomi1998", "主管 ****"),
        ("客服 ps2001 在线", "客服 **** 在线"),
        ("python2001 加我微信", "**** 加我微信"),
        # 全是大写的账号，和课程、航班长得像，没写明是什么就遮
        ("T：KEFU001", "T：****"),
        ("➕ KF12345", "➕ ****"),
        ("客服：KEFU8899，招人", "客服：****，招人"),
        ("主管 XIAOLI02", "主管 ****"),
        ("经理 AA5566", "经理 ****"),
        # 账号结尾碰巧是 wx、tg，后面又跟着另一个号
        ("微信：kefu_wx 13812345678", "微信：**** ****"),
        ("加v：ali_tg 13812345678", "加v：**** ****"),
        ("微信 kefu_vx https://abc-88.com", "微信 **** ****"),
        ("微信 kefu_vx 2837465510", "微信 **** ****"),
        ("**VX：kefu88vx**", "**VX：****"),
        # 送来时就打过码的：露着的开头也遮，和原来的星号并成一段
        ("微信 kefu****88", "微信 ****88"),
        ("加 wx12****56 日结", "加 wx****56 日结"),
        ("曝光 QQ1****89 是骗子", "曝光 QQ****89 是骗子"),
        # 编号后面才是账号
        ("加微信：1.lina_0923", "加微信：1.****"),
        ("加v：1、kefu88", "加v：1、****"),
        # 「名额」「人人」「岁末」不是单位，前面的数还是号
        ("群号 728400 名额有限", "群号 **** 名额有限"),
        ("群号 728400 万人大群", "群号 **** 万人大群"),
        ("群号 728400 块钱一个", "群号 **** 块钱一个"),
        ("加群 728400 人人都有", "加群 **** 人人都有"),
        ("QQ 12345 名额有限", "QQ **** 名额有限"),
        ("QQ 12345 人都叫他老王", "QQ **** 人都叫他老王"),
        ("QQ 728400 人都叫他老王", "QQ **** 人都叫他老王"),
        ("QQ 12300 人人都有", "QQ **** 人人都有"),
        ("QQ 12300 个个都赚", "QQ **** 个个都赚"),
        ("QQ 12300 名额有限", "QQ **** 名额有限"),
        ("QQ 12300 岁末活动", "QQ **** 岁末活动"),
        ("QQ 12300 折扣多多", "QQ **** 折扣多多"),
        # 标签和标签后面的符号，别的写法
        ("微信帐号：lina_88", "微信帐号：****"),
        ("帐号 lina_88", "帐号 ****"),
        ("官网xy.top/a帐号lina_88", "官网****帐号****"),
        ("Q号：728451903", "Q号：****"),
        ("扣号：728451903", "扣号：****"),
        ("V号：lina_88", "V号：****"),
        ("群1：728451903 群2：728451904", "群1：**** 群2：****"),
        ("【微信】wangls2023", "【微信】****"),
        ("微信→wangls2023", "微信→****"),
        ("微信👉wangls2023", "微信👉****"),
        ("加v->lina_88", "加v->****"),
        ("群→728451903", "群→****"),
    ],
)
def test_common_ways_to_dodge_masking_are_covered(text: str, masked: str) -> None:
    _assert_masked(text, masked)


@pytest.mark.parametrize(
    "number",
    [
        "138  0013  8000",
        "138\n0013\n8000",
        "138\n\n00138000",
        "1380 0138000",
        "13800 138000",
        "138001 38000",
        "13-80-01-38-00-0",
        "138·0013·8000",
        "138—0013—8000",
        "138_0013_8000",
        "138~0013~8000",
        "008613800138000",
        "0086-138-0013-8000",
        "１３８ ００１３ ８０００",
        "138零零一三8000",
        "一三八零零一三八零零零",
        "一三八〇〇一三八〇〇〇",
        "幺三八 零零幺三 八零零零",
        "1 3 8 0 0 1 3 8 0 0 0",
    ],
)
def test_phone_is_masked_however_it_is_split_or_spelled(number: str) -> None:
    _assert_masked(f"电话 {number}，找李姐", "电话 ****，找李姐")


@pytest.mark.parametrize(
    "number", ["139  2746  5183", "1392 7465183", "13927 465183", "139274 65183", "139·2746·5183", "139二七四六5183"]
)
def test_split_phone_is_masked_without_being_called_a_phone(number: str) -> None:
    _assert_masked(f"想做的找 {number}", "想做的找 ****")


def _assert_masked(text: str, masked: str) -> None:
    result = mask_sensitive_text(text)

    assert result == masked
    assert mask_sensitive_text(result) == result
    assert not contains_unmasked_sensitive_value(result)


@pytest.mark.parametrize(
    "text",
    [
        "版本 1.2.3 已更新",
        "版本 1.0.101.20240901 已发布",
        "价格 199.00 元",
        "余额 150.00000000 USDT",
        "加vip888群",
        "新增加version2.0 支持",
        "飞机票 199 元",
        "飞机 CA1831 下午三点到",
        "飞机：2026-10-01 出发",
        "复制后按 Ctrl+V Excel 表格里",
        "WeChat group 已建好",
        "高数（101）2024-2025学年第一学期",
        "活动 10.1-10.7",
        "步骤1.App里点设置",
        "讲义见 report.pdf",
        "订单号 2026052117100001",
        "1.TCP/IP协议 2.Work安排",
        "QQ9.7.1安装失败",
        "会议时间 UTC+8 2026-10-01 20:00",
        "宿舍 3101 3102 3105 3208 今晚查寝",
        "QQ是1999年上线的",
        "微信（9.9元）",
        "微信（WeChat）",
        "微信是一款聊天软件",
        "微信号是什么",
        "QQ是腾讯的",
        "微信是2024年改版的",
        "微信200元，现金100元，都收到了。",
        "微信8.0.50更新后打不开，怎么办？",
        "数据库课改用PostgreSQL 16，大家提前装好。",
        "mortgage and outgoing",
        "Q1-Q3销售额整理好了，麻烦财务复核。",
        "用Office2021打开课件，WPS会乱码。",
        "编译器增加VS2022支持，可以更新了。",
        "飞机 ca1831 延误了两个小时。",
        "飞机：CA1831 下午",
        "飞机：B737-800",
        "显存+VRAM24GB",
        "加video2024频道",
        "按 Ctrl+V abc12345 粘贴",
        "登录页面login.html换成新版了。",
        "页面report.html发群里了",
        "运行main.py报错，缺少依赖，帮我看看。",
        "复习重点：1.TCP三次握手 2.HTTP状态码 3.DNS解析。",
        "步骤1.App里点设置 2.Pro版才有",
        "截图 IMG_2031.heic 已上传。",
        "组件app.test.tsx改了",
        "名单见 list.xlsx",
        "作业report.final.v2.pdf交了",
        "快递单号 SF1368912345678，明天到。",
        "订单号 2026110512345678，麻烦改一下地址。",
        "户号 1100234567890，本月电费 156.32 元。",
        "高数101 2026-2027学年课表出来了",
        "单号 78912345678901",
        "交易单号 4200002468202601015566778899",
        "房租 3200 3500 3800 4200 都有，看你要多大。",
        "岗位薪资 5000-6000 6000-8000 两档，面试时谈。",
        "订单编号：3987654321098765432，什么时候发货？",
        "上课时间 0800-0950 1010-1200",
        "上课时间 0930-1130 1400-1730",
        "价格400 800 1200元",
        "版本 1.0.101.20240901",
        "加个微店",
        "增加Q群公告",
        "1.QQ：怎么登录",
        "13800138001390013900",
        "iPhone15 加我微信",
        "Win11 加我微信，帮你远程装",
        "Python3 加我微信交流",
        "小薇：hello",
        "客服热线 24 小时在线",
        "主管 iPhone15 丢了",
        "Part: abc12345",
        "T: 12:30 集合",
        "高价收微信号，加微信500元一个",
        "QQ20000块一个",
        "加微信2000人群",
        "加QQ10000人群",
        "薇姐 199 元一套",
        "套餐 150/2000/3000 三档",
        "预算 15000~200000 元",
        "工期 2026-10-01—2026-12-31",
        "分辨率 1920 1080 2560 1440",
        "一三五七九单号限行",
        "邮编 200000 200030 200040",
        # 找人的词后面是航班、车次、课程、房间、软件和版本
        "航空客服 MU5101航班因故障取消",
        "经理 G1234次高铁",
        "➕ G1234次",
        "T：MU5101",
        "AI助理 ChatGPT4",
        "智能助理GPT-4o",
        "AI助理 DeepSeek-V3",
        "客服 WiFi6路由器",
        "主管 Excel2019",
        "客服 RTX4090 有货吗",
        "导师 CS101课程",
        "经理 Room302",
        "客服 v1.2.3版本",
        "微信 win10 版",
        # 群后面的日期、尺码、人数和价钱
        "群号 2026-01-05 改的",
        "裙号 110 115 120 125 码都有",
        "裙：100-110 110-120 都有货",
        "进群 2000人 满了",
        "加扣 200元",
        "企鹅 2000只",
        "连衣裙 728451903 是货号",
        "折扣 728451903 是活动编号",
        # 平常说的卫星
        "今晚直播卫星：Starlink 发射",
        "卫星 20270102 发射",
        "飞机（MU5101）晚点",
        "飞机是B737-800",
        # 十位以上的金额，抄进结果时中间会空一格
        "4001234567元",
        "4001234567 元",
        # 数着往下写的、几年级的，不是号
        "进群 1 2 3 4 5 6 都满了",
        "家长群一二三四五六年级都有",
        # 「Q：」是在提问，QQ 号里没有字母
        "Q：Windows 11 24H2 能升吗",
        "Q：Office 365 怎么激活",
        "经理 A1203室",
        "【微信】123456 是你的验证码",
        "【微信】Android14 适配好了",
        "【微信】20270102 更新说明",
    ],
)
def test_ordinary_text_is_left_alone(text: str) -> None:
    assert mask_sensitive_text(text) == text


@pytest.mark.parametrize(
    ("text", "masked"),
    [
        ("加\u200b微\u200b信\u200b wx_\u200bdemo\u200b7788 领步骤", "加微信 **** 领步骤"),
        ("联系 138\u200d1234\u206012\u00ad34", "联系 ****"),
        ("加 wx_de\ufe0fmo7788", "加 wx_****"),
        ("\u202e反着写的字 加 wx_demo7788\u202c", "反着写的字 加 wx_****"),
        ("看 https://exa\ufeffmple.com/a", "看 ****"),
    ],
    ids=["零宽空格", "几种混着用", "变体符", "反向书写", "网址"],
)
def test_hidden_characters_cannot_keep_a_number_readable(text: str, masked: str) -> None:
    assert contains_unmasked_sensitive_value(text)
    assert mask_sensitive_text(text) == masked


@pytest.mark.parametrize("text", ["👨\u200d👩\u200d👧 加我❤\ufe0f", "1\ufe0f\u20e3 先看说明", "第一行\n第二行\t好"])
def test_emoji_and_line_breaks_survive(text: str) -> None:
    assert mask_sensitive_text(text) == text


# 规则认得的标签。大小写混着写、后面接什么符号都要试
_LABELS = (
    "vx wx qq tg weixin wechat telegram vx号 wx号 tg号 qq号 qq号码 v信 v 加v +v ➕v q 加q +q 微信 微信号 微信ID "
    "薇信 威信 薇 加薇 卫星 加卫星 卫星号 绿泡泡 飞机 电报 扣扣 抠抠 球球 扣 加扣 企鹅 企鹅号 客服 主管 t ➕ "
    "账号 帐号 账户 用户名 登录名 群 群号 群ID 群1 QQ群 微信群 进群 加群 裙 裙号 进裙 加裙 扣裙 v号 q号 扣号"
).split()


@pytest.mark.parametrize("label", _LABELS)
def test_what_masking_writes_is_never_taken_for_a_bare_account(label: str) -> None:
    """存案件前会再查一遍有没有没打码的号。打码写出来的样子要认得，单独一条、抄进报告、十二条连着都一样。"""
    for name in dict.fromkeys((label.lower(), label.upper(), label.title(), label.swapcase())):
        for mark in ("", " ", "_", "-", "@", ":", "：", ": ", "是", "（", "→", "】"):
            for account in ("kefu88", "kefu_88", "Kefu-88", "12345678", "728 451 903"):
                for code_of in (None, lambda secret: "gtsn"):
                    masked = mask_sensitive_text(f"有事，{name}{mark}{account}，再说", code_of)
                    if "****" not in masked:
                        continue  # 「v_kefu88」的 v 不算标签。该不该打码由上面几组例子管
                    written = masked.removeprefix("有事，").removesuffix("，再说")
                    for shown in (masked, written, f"留下的账号是 {written}。", "、".join([written] * 12)):
                        assert not contains_unmasked_sensitive_value(shown), shown
                        assert mask_sensitive_text(shown, code_of) == shown


def test_group_number_keeps_its_code_when_a_time_or_a_head_count_follows() -> None:
    """代号变了，同一个群就成了两个群。"""
    book = CodeBook(b"only-for-tests" * 3)
    codes = {
        code_in(mask_sensitive_text(text, book))
        for text in ("群号 728451903", "群号 728 451 903", "群号 728 451 903 8点开讲", "群号 728 451 903 20人")
    }

    assert len(codes) == 1 and codes != {None}
