from __future__ import annotations

import re
from collections.abc import Callable

_Replacement = str | Callable[[re.Match[str]], str]


def _mask_group_id(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_labeled_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_chat_app_account(match: re.Match[str]) -> str:
    prefixes = ("prefix", "prefix_v", "prefix_q", "prefix_low")
    return next(match.group(name) for name in prefixes if match.group(name)) + "****"


def _mask_prefixed_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_contextual_ocr_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


# 黑话里常见的另几种留联系方式的写法：加v、+V、➕微、WeChat、飞机、电报
# （「Ctrl+V」不算，所以 + 前面不能是字母）
_ADD = r"(?:(?<![A-Za-z])[+＋]|(?<![增添])加(?:我|个|下|一下|老师|客服)?|➕)"
_ADD_V = rf"(?:{_ADD}\s?(?:v|微))"
# 「V：abc123」「我的v：abc123」，只有带冒号才算
_V_COLON = r"(?:(?<![A-Za-z0-9])v(?=\s*[:：]))"
CHAT_APP_LABEL = rf"(?:wechat|weixin|飞机|电报|{_ADD_V}|{_V_COLON})"
# 「加q 123456789」「Q：123456789」
ADD_Q_LABEL = rf"(?:{_ADD}\s?q|(?<![A-Za-z0-9])q(?=\s*[:：]))"
# PostgreSQL、outgoing 里也有 tg，所以英文的几个前面不能连着字母
ACCOUNT_WORD = (
    r"(?:微信(?:号码?|\s?ID)?|扣扣号?|(?<![A-Za-z0-9])wx号?|"
    r"(?<![A-Za-z])(?:vx号?(?!lan|works)|v信|qq号码?|qq|tg号|tg|telegram)|"
    r"用户账号|账号|账户|用户名|登录名)"
)
# 上面这些词后面的东西，要像账号才遮：带数字或下划线，或者前面有冒号。
# 「飞机 CA1831」是航班，「加vip888群」「新增加version2」也不是账号。
_HANDLE = r"[A-Za-z][A-Za-z0-9_.-]{4,31}"
_HANDLE_WITH_DIGIT = rf"(?=[A-Za-z_.-]{{1,32}}\d|[A-Za-z0-9.-]{{1,32}}_){_HANDLE}"
# 航班号 CA1831、mu5101，机型 B737-800、A320neo
_FLIGHT = (
    r"(?:(?-i:[A-Z]{2})\d{3,4}|(?:ca|mu|cz|hu|zh|mf|sc|fm|ho|gs|jd|kn|pn|tv|eu|cx|ka)\d{3,4}|"
    r"[ab]\d{3}(?:-\d{3}|neo|ceo)?)(?![A-Za-z0-9_]|-[A-Za-z0-9])"
)
_V_WORD = (
    r"(?:ip|er|ideo|alue|isa|pn|iew|lan|ol|ram|ga|s\s?code|s20\d\d|ite|ue|mware|isio|isual)"
)
CHAT_APP_ACCOUNT = (
    # 先看首字，绝大多数字不用往下试
    r"(?=[wvq飞电加+＋➕])(?:"
    rf"(?P<prefix>(?!飞机\s*[:：]\s*{_FLIGHT}){CHAT_APP_LABEL}\s*[:：@]\s*)"
    rf"(?:{_HANDLE}|\d{{7,12}}(?!\d))|"
    rf"(?P<prefix_v>(?:(?:wechat|weixin|{_ADD_V})(?:\s*[_-])?|"
    rf"(?!飞机[_-]{_FLIGHT})(?:飞机|电报)[_-])\s*)(?!(?<=v){_V_WORD})"
    rf"(?:{_HANDLE_WITH_DIGIT}|\d{{7,12}}(?!\d))|"
    rf"(?P<prefix_q>{ADD_Q_LABEL}(?:\s*[:：])?\s*)(?:{_HANDLE_WITH_DIGIT}|\d{{5,12}}(?!\d))|"
    rf"(?P<prefix_low>(?:(?!飞机\s*{_FLIGHT})飞机|电报|{_ADD_V}(?=\s))\s*)(?-i:(?=[a-z]){_HANDLE}))"
)

# 网址后面常常紧跟着「加微信」「进群」，网址要在这里停住，后面的账号才轮得到下一条规则
_URL_STOP = (
    r"(?:(?<=[\u4e00-\u9fff])(?:qq|vx|wx|tg|v信)|账号|卡号|银行卡|身份证|"
    r"[\u4e00-\u9fff]\d{3,4}[\s-]\d{4}|"
    r"qq号?(?:\s{1,3}|\s{0,3}[:：]\s{0,3})\d{5}|群\s{0,3}[:：]?\s{0,3}\d{5}|"
    # 「/联系我们/x」「/手机版/x」是网址里的一段路径，不停
    r"(?:(?<!/)|(?![\u4e00-\u9fff]{1,9}[/?=]))"
    r"(?:[加+]?微信|加[vVqQ]|电话|手机|电报|飞机|[加进]群|群号|客服|联系)|"
    # t.me/+Qxxxx 里的 +Q 是邀请码的一部分，后面是空格或冒号才算「+Q」
    r"[+][vVqQ][xX信]?(?=[\s:：]))"
)
_URL_CHAR = (
    r"(?:[^\s\"'，。；、（）！【】《》「」“”…+qQvVwWtT\u4e00-\u9fff]|"
    rf"(?!{_URL_STOP})[+qQvVwWtT\u4e00-\u9fff])"
)
_MASKED_AHEAD = rf"(?!{_URL_CHAR}{{0,200}}\*{{2,}})"
# 「1.QQ」「2.HTTP状态码」「3.App里」是编号加内容，不是域名；58.com、88.app/x 才是
_COMMON_TLD = (
    r"(?:com|cn|net|org|cc|top|vip|xyz|la|me|tv|io|co|info|site|club|shop|link|live|pro|icu|biz|"
    r"app|wang|ltd|fun|tk|ml|gq|pw|ws|cyou|online|store|ink|work|gg|hk|tw|ru|us)"
)
_NOT_DOMAIN = (
    r"(?!\d{1,2}\.(?:qq|vx|wx|tg|wechat|telegram)(?![./][A-Za-z0-9])|"
    r"1?\d\.(?:app|vip|pro|live|link|shop|club|info|top|fun|tv|io|me|online|store|ink|"
    r"work|gg|hk|tw|us)(?![A-Za-z0-9.-]|/[A-Za-z0-9#]|\?[A-Za-z0-9_]+=)|"
    rf"\d{{1,2}}\.(?!{_COMMON_TLD}(?![A-Za-z]))[A-Za-z][A-Za-z0-9]*"
    r"(?![A-Za-z0-9]|[.:/-][A-Za-z0-9]*[.:/?]|/#))"
)
# 「报告.pdf」「login.html」是文件名
_FILE_EXT = (
    r"(?:(?:pdf|docx?|xlsx?|pptx?|txt|png|jpe?g|js|json|csv|mp4|exe)(?![A-Za-z0-9])|"
    # .zip .sh .md 也是真域名后缀，后面跟着路径或端口时还当网址
    r"(?:html?|css|vue|tsx?|jsx|py|ipynb|java|cpp|php|sql|sh|bat|ya?ml|xml|ini|conf|log|md|"
    r"zip|rar|7z|tar|gz|apk|dmg|iso|jar|bin|dll|gif|webp|svg|heic|bmp|psd|mp3|mov|avi|mkv|wav|"
    r"m4a|epub|caj|bak)(?![A-Za-z0-9/:]))"
)

LONG_MENTION_LIKE_TOKEN_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])@[A-Za-z0-9_.-]{128,}(?![A-Za-z0-9_.*-])"
)

CONTEXTUAL_OCR_ACCOUNT_RE = re.compile(
    r"(?P<prefix>(?:请(?:您|你)?先添加|请先添加|添加我|添加|加我|联系我|联系|私信|发送|发给我|找我|"
    r"对我发送|对我发|加好友|添加好友)\s*)"
    r"(?!(?:wx|qq|tg|telegram)[_-]?\*{2,})"
    r"[@OQ]?"
    r"(?!(?:wx|qq|tg|telegram)(?:\b|[_-]))"
    r"(?![A-Za-z][A-Za-z0-9_.-]*\.[A-Za-z0-9_.-]*)"
    # 后面是 @域名 的是邮箱，留给邮箱规则整个遮
    r"(?=[A-Za-z][A-Za-z0-9_.-]{4,39}(?![A-Za-z0-9_.*-]|@[A-Za-z0-9-]+\.))"
    r"[A-Za-z][A-Za-z0-9_.-]{0,39}"
    r"(?![A-Za-z0-9_.*-])",
    re.IGNORECASE,
)

COMMAND_MENTION_ACCOUNT_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])"
    r"/[A-Za-z0-9_]{1,16}@[A-Za-z0-9_][A-Za-z0-9_.-]{1,64}[A-Za-z0-9_]"
    r"(?![A-Za-z0-9_.*-])",
    re.IGNORECASE,
)

OCR_ACCOUNT_TOKEN_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])"
    # 「Q1-Q3」「Q4-2026」是季度，Office2021、OnePlus12 是产品名
    # 「QQ9.7.1」是版本号
    r"(?!Q[1-4]-(?:Q[1-4]|20\d\d)(?![A-Za-z0-9])|Office|OnePlus|OPPO|Oracle|"
    r"QQ\d{1,2}(?:\.\d{1,3})+(?![A-Za-z0-9_-]))"
    r"[QO]"
    r"(?=[A-Za-z0-9_.-]{4,39}(?![A-Za-z0-9_.*-]))"
    r"(?=[A-Za-z0-9_.-]*(?:bot|[0-9].*[0-9]))"
    r"[A-Za-z0-9_.-]*"
    r"(?![A-Za-z0-9_.*-])",
)


SENSITIVE_RULES: tuple[tuple[re.Pattern[str], str, _Replacement], ...] = (
    (
        re.compile(rf"https?://{_MASKED_AHEAD}{_URL_CHAR}+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        re.compile(rf"(?:www\.){_MASKED_AHEAD}{_URL_CHAR}+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        re.compile(rf"(?:t\.me|telegram\.me)/{_MASKED_AHEAD}{_URL_CHAR}+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        CONTEXTUAL_OCR_ACCOUNT_RE,
        "account",
        _mask_contextual_ocr_account,
    ),
    (
        COMMAND_MENTION_ACCOUNT_RE,
        "account",
        "****",
    ),
    (
        OCR_ACCOUNT_TOKEN_RE,
        "account",
        "****",
    ),
    # 邮箱要排在域名前面，不然 name@mail.example.com 只遮掉 example.com，名字会留下来
    # 只认英文字符：「hr@qq.com或hr-li@163.com」是两个邮箱，中间的「或」不属于任何一个
    (
        re.compile(
            r"(?<![A-Za-z0-9_.+*-])[.+*-]*[A-Za-z0-9_][A-Za-z0-9_.+*-]*"
            r"@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+"
        ),
        "email",
        "****",
    ),
    (
        re.compile(
            rf"(?<![A-Za-z0-9@])(?=[A-Za-z0-9-]){_NOT_DOMAIN}(?:[A-Za-z0-9-]{{1,63}}\.){{1,10}}"
            rf"(?!{_FILE_EXT})[A-Za-z]{{2,}}(?![A-Za-z0-9.-]{{0,40}}\.{_FILE_EXT})"
            rf"(?::\d{{2,5}})?(?:(?:/|[?#](?=[A-Za-z0-9_%-]+=)){_URL_CHAR}*)?",
            re.IGNORECASE,
        ),
        "url",
        "****",
    ),
    # 身份证号
    (
        re.compile(
            r"(?<![A-Za-z0-9])[1-9]\d{5}[\s-]?(?:19|20)\d{2}"
            r"(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?![A-Za-z0-9])"
        ),
        "id_card",
        "****",
    ),
    # 银行卡号：16 到 19 位，常四位一隔
    (
        re.compile(
            r"(?P<prefix>(?:银行卡号?|卡号|[工农中建招交]行|汇到|打到|转到)(?:\s*[:：_是为-])?\s*)"
            r"\d(?:[\s-]?\d){15,18}(?![A-Za-z0-9])"
        ),
        "bank_card",
        _mask_labeled_account,
    ),
    (
        re.compile(
            # 「3200 3500 3800 4200」是四个价格，「3101 3102 3105 3208」是四个房间号
            r"(?<![A-Za-z0-9.*])(?!(?:\d{3}[09][\s-]){3}\d{3}[09](?!\d))"
            r"(?!(?P<first>\d)\d{3}(?:[\s-](?P=first)\d{3}){3}(?![\s-]?\d))"
            # 17 到 19 位的只认常见开头（银联 6、工行 9558、农行 9559、建行 4367、中行 4563），别的多半是订单号
            r"(?:(?:6\d{3}|955[89]|4367|4563)(?:[\s-]?\d{4}){3}(?:[\s-]?\d{1,3})?|"
            r"[3-5]\d{3}(?:[\s-]?\d{4}){3})(?![A-Za-z0-9])"
        ),
        "bank_card",
        "****",
    ),
    (re.compile(r"(?<!UTC)(?<!GMT)\+\d{1,3}(?:[\s-]*\d){7,14}"), "phone", "****"),
    # 前后都不能再连着数字：订单号、快递单号里也会碰巧有一段 1 开头的 11 位数
    (
        re.compile(
            r"(?<!\d)(?:\+?86[\s-]*)?[1１][3-9３-９]\d[\s-]?\d{4}[\s-]?\d{4}(?!\d)|"
            r"(?<!\d)(?:1[3-9]\d{9}){2,3}(?!\d)"
        ),
        "phone",
        "****",
    ),
    # 「手机号1380013800012点后打」：前面写明了是电话，后面连着别的数字也遮
    (
        re.compile(
            r"(?P<prefix>(?:手机号?码?|电话|致电)(?:\s*[:：_-])?\s*)1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}"
        ),
        "phone",
        _mask_labeled_account,
    ),
    # 138.0013.8000、（138）0013-8000
    (
        re.compile(
            r"(?<![\d.])(?:\+?86[\s.-]*)?(?:[1１][3-9３-９]\d\.\d{4}\.\d{4}(?![\d.])|"
            r"[（(][1１][3-9３-９]\d[）)][\s.-]?\d{4}[\s.-]?\d{4})"
        ),
        "phone",
        "****",
    ),
    (
        re.compile(r"(?:\+?86[\s-]*)?1[\s-]+[3-9](?:[\s-]+\d){9}"),
        "phone",
        "****",
    ),
    # 座机和 400 电话。「上课时间 0800-0950 1010」不是，所以中间隔开时后半段要以 2 到 9 开头
    (
        re.compile(
            r"(?<![A-Za-z0-9.-])(?:0\d{2,3}[\s-]?|[（(]0\d{2,3}[）)]\s?)"
            r"(?:\d{7,8}|[2-9]\d{2,3}[\s-]\d{4})(?![A-Za-z0-9])|"
            r"(?<![A-Za-z0-9.-])[48]00-?\d{3}-?\d{4}(?![A-Za-z0-9元-])"
        ),
        "phone",
        "****",
    ),
    (re.compile(r"(?<!\d)1\d{10}(?!\d)"), "phone", "****"),
    (
        re.compile(
            r"(?P<prefix>(?:群号码|群号|qq群|微信群|群ID|加群|进群|群)"
            r"(?:\s*[:：_-]|(?<=号)[是为]|(?<=号码)[是为])?\s*)\d{6,12}",
            re.IGNORECASE,
        ),
        "group",
        _mask_group_id,
    ),
    (
        re.compile(
            rf"(?P<prefix>(?=[微扣wvqt用账登]){ACCOUNT_WORD}"
            # 「微信是abc123」「微信（abc123）」也算；「QQ是腾讯的」「微信（WeChat）」后面没有数字，不算
            r"(?:\s*[:：_-]|@|(?:[是为](?:\s*[:：])?|(?:\s*[:：])?\s*[（(【「“])"
            r"(?=\s*(?:[A-Za-z][A-Za-z-]*[_\d]|\d{5,12}(?!\d))))?\s*)"
            r"(?!(?:wx|qq|tg|telegram)[_-]?\*{2,})"
            # 「微信8.0.50」是版本号，「微信200元」是钱，「微信2024年改版」是年份
            r"(?!\d{1,2}(?:\.\d{1,3}){1,3}(?![A-Za-z0-9_-])|"
            r"\d{1,6}(?:\.\d+)?\s*(?:[元块]|个(?!人))|(?:19|20)\d{2}年)"
            r"(?!\*{2,})[A-Za-z0-9._-]{3,32}",
            re.IGNORECASE,
        ),
        "account",
        _mask_labeled_account,
    ),
    (
        re.compile(CHAT_APP_ACCOUNT, re.IGNORECASE),
        "account",
        _mask_chat_app_account,
    ),
    (
        re.compile(
            r"(?<![A-Za-z0-9_*])"
            r"(?P<prefix>(?:wx|qq|tg|telegram)[_-]?)(?!\*{2,})[A-Za-z0-9_]{3,24}"
            r"(?![A-Za-z0-9_*])",
            re.IGNORECASE,
        ),
        "account",
        _mask_prefixed_account,
    ),
    (
        re.compile(
            r"(?<![A-Za-z0-9_.*-])(?:/[A-Za-z0-9_]{1,16})?"
            r"@[A-Za-z0-9_][A-Za-z0-9_.-]{1,30}[A-Za-z0-9_]"
            r"(?![A-Za-z0-9_.*-])"
        ),
        "account",
        "****",
    ),
)

# 送来时只遮了中间四位的手机号，也整个遮掉；要赶在账号规则之前
_HALF_MASKED_PHONE = (re.compile(r"(?<!\d)1\d{2}\*{4}\d{4}(?!\d)"), "phone", "****")
_FIRST_PHONE = next(i for i, (_, flag, _) in enumerate(SENSITIVE_RULES) if flag == "phone")
REDACTION_RULES: tuple[tuple[re.Pattern[str], str, _Replacement], ...] = (
    *SENSITIVE_RULES[:_FIRST_PHONE],
    _HALF_MASKED_PHONE,
    *SENSITIVE_RULES[_FIRST_PHONE:],
)

SENSITIVE_PATTERNS = tuple(pattern for pattern, _, _ in SENSITIVE_RULES)


def contains_unmasked_sensitive_value(value: object) -> bool:
    if isinstance(value, str):
        if LONG_MENTION_LIKE_TOKEN_RE.search(value) is not None:
            return True
        return any(pattern.search(value) for pattern in SENSITIVE_PATTERNS)
    if isinstance(value, dict):
        return any(contains_unmasked_sensitive_value(item) for item in value.values())
    if isinstance(value, list):
        return any(contains_unmasked_sensitive_value(item) for item in value)
    return False


def mask_sensitive_text(value: str) -> str:
    masked, _ = mask_sensitive_text_with_flags(value)
    return masked


def mask_sensitive_text_with_flags(value: str) -> tuple[str, list[str]]:
    masked = value
    flags: list[str] = []
    if LONG_MENTION_LIKE_TOKEN_RE.search(masked) is not None:
        flags.append("account")
        masked = LONG_MENTION_LIKE_TOKEN_RE.sub("****", masked)
    for pattern, flag, replacement in REDACTION_RULES:
        if pattern.search(masked) is not None and flag not in flags:
            flags.append(flag)
        masked = pattern.sub(replacement, masked)
    return masked, flags
