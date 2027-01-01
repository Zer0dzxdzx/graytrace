from __future__ import annotations

from time import perf_counter

import pytest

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
        "群" + " " * 20_000 + "，",
        "加v" + " " * 20_000 + "，",
        "卡号" + " " * 20_000 + "，",
        "https://" + "加" * 20_000,
        "t.me/" * 1_000 + "**",
    ],
    ids=["dots", "dashes", "label", "group", "nickname", "card", "link-then-chinese", "links"],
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
    ],
)
def test_common_ways_to_dodge_masking_are_covered(text: str, masked: str) -> None:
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
    ],
)
def test_ordinary_text_is_left_alone(text: str) -> None:
    assert mask_sensitive_text(text) == text
