from __future__ import annotations

import re
import string
from collections.abc import Callable

from backend.core.pseudonym import (
    CHINESE_DIGITS,
    NUMBER_GAPS,
    CodedText,
    gap_after,
    whole_secret,
)

_Replacement = str | Callable[[re.Match[str]], str]
# 给一个号算代号；返回空字符串表示不给
CodeOf = Callable[[str], str]


def _keep_prefix(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_chat_app_account(match: re.Match[str]) -> str:
    prefixes = ("prefix", "prefix_v", "prefix_q", "prefix_low")
    return next(match.group(name) for name in prefixes if match.group(name)) + "****"


# 全角写的「ｗｘ＿ａｂｃ」「１３８」和半角一样遮。一个字换一个字，位置不变
_HALF_WIDTH = str.maketrans(
    {chr(ord(char) + 0xFEE0): char for char in string.ascii_letters + string.digits + "_-.@"}
)
_FULL_WIDTH_RE = re.compile("[" + "".join(map(chr, _HALF_WIDTH)) + "]")


def _half_width(text: str) -> str:
    return text.translate(_HALF_WIDTH) if _FULL_WIDTH_RE.search(text) else text


# 看不见的字符：零宽空格、改变书写方向的、软连字符。夹在账号中间，规则就认不出来，看着却还是完整的号。
# 表情里的连接符（👨‍👩‍👧）和变体符（❤️、1️⃣）要留着
_EMOJI = r"\u2190-\u2bff\ufe0f\U0001f000-\U0001faff"
_INVISIBLE_RE = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180e"
    r"\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb"
    r"\U000e0000-\U000e007f]|"
    rf"(?<![{_EMOJI}])\u200d|\u200d(?![{_EMOJI}])|(?<=[A-Za-z0-9_])[\ufe00-\ufe0f](?!\u20e3)"
)


def visible_text(text: str) -> str:
    """去掉看不见的字符，剩下的就是人看到的样子。"""
    return _INVISIBLE_RE.sub("", text)


# ---------- 一看就不是账号的东西 ----------
# 所有靠标签认账号的规则，都先用 _START 挡掉两样：已经遮好的，和这张表里的。
# 再碰到误遮的写法，往这张表里加，不在某一条规则里单独开口子

YUAN = r"元(?![旦宵])"
# 「微信500元一个」「QQ2000人群」。长的只认整百的：「加q 654321 块钱」「QQ 12345 名额有限」多半真是 QQ 号。
# 「人人都有」「名额」「岁末」里的人、名、岁不是单位
_PRICE_OR_COUNT = (
    rf"(?:(?:\d{{1,5}}|\d{{4}}00)(?:\.\d+)?[^\S\n]*(?:{YUAN}|块)|"
    r"(?:\d{1,4}|\d{3}00)(?:\.\d+)?[^\S\n]*"
    r"(?:[%％]|折(?!扣)|岁(?![末月])|万(?!能)|人(?![工在人])|个(?![人个])|[位名](?![置片字称额])|天(?!天)))"
)
# 「8点开讲」「8:30」「5月」「2026-01-05」「2024年」「Q3-2026」。「点我」不是几点
_TIME = (
    r"(?:\d{1,2}\s?(?:[:：]\d{2}|点(?![我击])|[月日号时](?!码)|分钟|小时)|"
    r"(?:19|20)\d{2}(?:\s?年|(?:[-./](?:0?[1-9]|[12]\d|3[01])){1,2}(?![\d-])|(?:\s[0-3]?\d){2}(?!\d))|"
    r"q[1-4]-20\d{2}(?!\d))"
)
# 从 1 挨个往下数：「1 2 3 4 5 6」
_COUNTING = r"1\s2\s3" + "".join(rf"(?:\s{digit}" for digit in range(4, 10)) + ")?" * 6 + r"(?!\s?\d)"
# 一串数：「50 100 200元」「110 115 120 码」「18 20 22 点」「10-12 14-16」「一二三年级」，
# 还有「1.QQ… 2.微信…」里的编号
_ROUND = r"(?!0)\d{0,3}(?:[058]0|99)(?!\d)"
_NUMBER_LIST = (
    rf"(?:{_ROUND}(?:[ ~/、-]{{1,3}}{_ROUND}){{1,9}}(?![ ~/-]{{1,3}}\d)|"
    r"(?:[12]?\d{2}\s){2,9}[12]?\d{2}\s?(?:码|cm|厘米)|(?:1\d[05]\s){2,9}1\d[05](?!\d)|"
    r"(?:\d{1,2}\s){2,9}\d{1,2}\s?点(?![我击])|1?\d{1,2}-1?\d{1,2}(?:\s1?\d{1,2}-1?\d{1,2}){1,9}(?![\d-])|"
    rf"{_COUNTING}|[一二三四五六七八九]{{2,9}}(?:年级|单元|季度)|\d[.、)）](?!\d))"
)
# 「G1234次」「MU5101航班」
_AIRLINES = "ca|mu|cz|hu|zh|mf|sc|fm|ho|gs|jd|kn|pn|tv|eu|cx|ka"
_AIRLINE = rf"(?:{_AIRLINES})\d{{3,4}}"
_TRIP = rf"(?:[gdcktzy]\d{{1,4}}\s?(?:次|高铁|动车|列车|火车)|{_AIRLINE}\s?(?:次|航班|起飞|延误|取消|晚点))"
# 「微信8.0.50」「v1.2.3」
_VERSION = r"\d{1,2}(?:\.\d{1,3}){1,3}"
# 「iPhone15」「Excel2019」「GPT-4o」「Ubuntu22.04」。
# 中间是下划线的、数字不像版本的（python_88、win5566、xiaomi1998）还是账号。
# 这些名字也常拿来起账号，所以只在找人的词后面、「加我微信」前面才放过；明写了微信、QQ 的照样遮
_PRODUCT = (
    r"(?:(?:i(?:phone|pad|mac|os)|airpods|macbook|macos|android|redmi|xiaomi|mate|nova|honor|oneplus|oppo|"
    r"vivo|iqoo|galaxy|switch|xbox|windows|win|ubuntu|office|python|java|matlab|"
    r"autocad|claude|gemini|deepseek|qwen|llama|wi-?fi|usb|type-?c)"
    rf"[\s-]?v?(?:{_VERSION}|[12]?\d|[3-9]0)|(?:chat)?gpt[\s-]?\d(?:\.\d)?[a-z]?|[rg]tx[\s-]?\d{{1,5}}[a-z]?|"
    # 2001、2008 更像出生的年份
    r"(?:windows|office|excel|word|ppt|wps|ps|photoshop|matlab|autocad)[\s-]?20[12]\d)"
    r"(?:\s?(?:pro|max|plus|ultra|mini|neo))*(?![A-Za-z0-9_]|[.-][A-Za-z0-9])"
)
_NOT_ACCOUNT = (
    rf"(?:(?<![@_]){_PRICE_OR_COUNT}|{_TIME}|{_NUMBER_LIST}|{_TRIP}|"
    rf"v?{_VERSION}(?![A-Za-z0-9_-])|{_PRODUCT}\s?版(?!主))"
)

# ---------- 后面跟着账号的词 ----------

# 英文的几个常直接连着下划线：vx_abc、WeChat-abc
APP_WORD = r"(?:wechat|weixin|telegram|wx|vx|qq|tg)"
# 打码写出来的总是「标签 + 星号」，标签和后面的符号原样留着。认出这个样子，就不会把 vx_ 再当成账号。
# 「wx_wx_****」不是打码写的：前一个 wx_ 已经是标签，后一个是账号露出来的开头。
# 「kefu_wx ****」也不是：wx 是账号的结尾，后面遮掉的是另一个号
_MASKED = rf"(?:(?<![A-Za-z][_-])(?:{APP_WORD}(?:号码?|id)?|id)[\s:：@_-]*)?\*{{2,}}"
_START = rf"(?![_-]?(?:{_MASKED}|{_NOT_ACCOUNT}))"

# PostgreSQL、outgoing 里也有 tg，所以英文的几个前面不能连着字母
ACCOUNT_WORD = (
    r"(?:微\s?信(?:号码?|\s?ID)?|扣扣号?|(?<![A-Za-z0-9])wx号?|"
    r"(?<![A-Za-z])(?:vx号?(?!lan|\s?works)|v信|qq号码?|qq|tg号|tg|telegram)|"
    r"(?:用户)?[账帐]号|[账帐]户|用户名|登录名)"
)
# 黑话里常见的另几种：加v、+V、➕微、飞机、电报。「Ctrl+V」不算，所以 + 前面不能是字母
_ADD = r"(?:(?<![A-Za-z])[+＋]|(?<![增添])加(?:我|个|下|一下|老师|客服)?|➕)"
_ADD_V = rf"(?:{_ADD}\s?(?:v|微))"
# 「V：abc123」「我的v：abc123」，只有带冒号才算
_HEART = r"(?:[❤♥]\ufe0f?)"
_V_COLON = rf"(?:(?<![A-Za-z0-9])v{_HEART}?号?(?=\s*[:：]))"
# 航班号 CA1831、mu5101，机型 B737-800、A320neo
_CODE_END = r"(?![A-Za-z0-9_]|-[A-Za-z0-9])"
_FLIGHT = (
    rf"(?:(?-i:[A-Z]{{2}})\d{{3,4}}|{_AIRLINE}|[ab]\d{{3}}(?:-\d{{3}}|neo|ceo)?|7\d7-\d{{3}}){_CODE_END}"
)
# 大写字母加几位数字多半是代号：CS101、CVPR2026、SKU10086
_CODE_NAME = rf"(?-i:[A-Z]\d{{1,4}}|[A-Z]{{2,8}}-?\d{{1,5}}){_CODE_END}"
_DAY = r"20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)"
# 飞机、卫星本来是平常的词。后面是航班、日期，或者「卫星：Starlink」这样一个纯字母的词，就不是在留账号
_PLANE = rf"飞机(?!\s*(?:[:：_是为（(-]\s*)?(?:{_FLIGHT}|{_DAY})|\s*{_CODE_NAME})"
_SATELLITE = (
    rf"(?:(?<=[加我])卫星|卫星(?=号)|卫星(?!\s*(?:[:：@_是为（(-]\s*)?(?:{_DAY}|"
    r"(?:starlink|landsat|sentinel|beidou)[\s-]?\d{1,5}[a-z]?(?![A-Za-z0-9_])|[A-Za-z-]+(?![A-Za-z0-9_.-]))))"
)
CHAT_APP_LABEL = (
    rf"(?:(?:wechat|weixin|{_PLANE}|电报|薇信|威信|绿泡泡|{_SATELLITE}|{_ADD_V})号?|{_V_COLON})"
)
# 「小薇：hello」的薇是人名，所以单个「薇」后面要像账号才算
_WEI = rf"(?:(?<![\u4e00-\u9fff])|(?<=[加我的是]))[薇威]{_HEART}?"
# QQ 的外号。单个「q」「扣」后面要有六位数字才算：「想看的扣1」「扣666666」是在刷屏
_SIX_DIGITS = r"\s*(?!(?:1+|6+|8+)(?!\d))\d{3}[ -]?\d[ -]?\d{2}"
_KOU = rf"(?<![扣折回抵纽])扣(?!扣)号?(?=\s*[:：]|{_SIX_DIGITS}|\s*(?:\*\*|[A-Za-z]))"
ADD_Q_LABEL = (
    rf"(?:{_ADD}\s?(?:q(?!q)|扣(?!扣))号?|(?<![A-Za-z0-9])q号?(?=\s*[:：]|{_SIX_DIGITS})|"
    rf"(?:企鹅|🐧|抠抠|蔻蔻|球球)号?|{_KOU})"
)
# 「裙」说的是群。「连衣裙」「短裙」不算。「群1：… 群2：…」是排了号的几个群
_GROUP_LABEL = (
    r"(?:(?:群|裙(?=号)|(?:(?<![\u4e00-\u9fff])|(?<=[加进入的是扣鹅信]))裙)"
    r"(?:号码?|\s?ID|\d{1,2}(?=\s*[:：]))?)"
)

# ---------- 账号长什么样 ----------

# 「飞机」「加v」这些词后面的东西，要像账号才遮：带数字或下划线，或者前面有冒号
_HANDLE = r"[A-Za-z][A-Za-z0-9_.-]{4,31}"
_HANDLE_WITH_DIGIT = rf"(?=[A-Za-z_.-]{{1,32}}\d|[A-Za-z0-9.-]{{1,32}}_){_HANDLE}"
# 「728 451 903」。后面另起的「8点」「20人」不算在里面；前面还不满七位时，
# 「728 451 903人满了」的 903 仍是号，只有一两位数的才算另起
_BREAK = r"(?:[ \t·•—–_-]{1,2}|\.(?=\d{3}))"
_SPACED_NUMBER = (
    rf"(?:\d{{7,}}|\d{{6}}(?={_BREAK}{_NOT_ACCOUNT})|"
    rf"\d(?:(?:{_BREAK}(?!(?!\d{{3}}){_NOT_ACCOUNT}))?\d){{5,6}}(?:(?:{_BREAK}(?!{_NOT_ACCOUNT}))?\d){{0,4}})(?!\d)"
    # 中间不空格、只用点和横线连着的，再长也是同一串
    rf"(?:[._-](?!{_NOT_ACCOUNT})\d+)*"
)
_CHINESE_NUMBER = rf"[{CHINESE_DIGITS}\d]{{6,12}}(?![{CHINESE_DIGITS}\d])"
# 「xiao mei 8899」「x i a o m e i 8 8 9 9」：账号中间空了格。后面是「元」「点」的数字不是账号
_SPACED_HANDLE = (
    rf"(?:(?:(?!{APP_WORD}\s)[A-Za-z]{{2,12}}[ \t]){{1,3}}[A-Za-z]{{0,12}}\d{{2,8}}|"
    r"[A-Za-z](?:[ \t][A-Za-z0-9_]){5,31})"
    r"(?![A-Za-z0-9_]|[-./:]\d|\s?[元块点天人个条名月日号岁折%万千百米年时分秒周楼])"
)
# 标签和号之间的符号。「微信是abc123」「微信（abc123）」也算。
# 「【微信】abc123」「微信→abc123」后面要像账号，而且不是验证码、日期和软件名
_POINTER = (
    rf"\s*(?:[】」”]|[-=]{{0,2}}[>→➡👉]\ufe0f?)"
    rf"(?=\s*(?!{_PRODUCT}|{_DAY})(?:{_HANDLE_WITH_DIGIT}|\d(?:[ -]?\d){{6,11}}(?!\d)))"
)
# 「加微信：1.abc123 2.abc456」里的编号
_LIST_MARK = r"(?:\d[.、)）]\s?(?=[A-Za-z][A-Za-z.-]*[_\d]))?"
_SEP = (
    rf"(?:{_POINTER}|\s*+(?:[:：@_-](?:\s*+[（(【「“])?|[是为](?:\s*+[:：])?|[（(【「“]))?\s*+{_LIST_MARK}"
)

_V_WORD = (
    r"(?:ip|er|ideo|alue|isa|pn|iew|lan|ol|ram|ga|s\s?code|s20\d\d|ite|ue|mware|isio|isual)"
)
CHAT_APP_ACCOUNT = (
    # 先看首字，绝大多数字不用往下试
    r"(?=[wvq飞电加+＋➕薇威卫绿扣企🐧抠蔻球])(?:"
    rf"(?P<prefix>{CHAT_APP_LABEL}\s*[:：@]\s*){_START}(?:{_HANDLE}|\d{{7,12}}(?!\d))|"
    rf"(?P<prefix_v>(?:{CHAT_APP_LABEL}|{_WEI}){_SEP}){_START}(?!(?<=v){_V_WORD})"
    rf"(?:{_HANDLE_WITH_DIGIT}|\d{{7,12}}(?!\d))|"
    rf"(?P<prefix_q>{ADD_Q_LABEL}{_SEP}){_START}(?:{_HANDLE_WITH_DIGIT}|\d{{5,12}}(?!\d))|"
    # 纯小写字母的，只有这几个词后面才算
    rf"(?P<prefix_low>(?:{_PLANE}|电报|{_ADD_V}(?=\s))\s*)(?-i:(?=[a-z])){_HANDLE})"
)
# 「lanlan_2291 加我微信」：账号写在前面。iPhone15 这样的是商品；后面另外写了账号的，也不算
_ACCOUNT_THEN_ADD_ME = (
    rf"(?<![A-Za-z0-9_.*@/-])(?=[A-Za-z]){_START}(?!{_PRODUCT}){_HANDLE_WITH_DIGIT}"
    r"(?=[\s，,]{0,3}(?:请|来)?加我的?(?:微\s?信|薇信?|vx|wx|v)(?![A-Za-z]|号?\s*[:：]?\s*[A-Za-z0-9*]))"
)
# 「主管 hr_xiaoli02」「T: kefu_sms88」「➕ abc12345」：没写是什么号，后面像账号的才算。
# 这些词后面也常有航班、软件、课程和房间。「CS101课程」「A1203室」写明了是什么才放过，
# 单独一个 KEFU8899 分不清，照样遮
_NAMED_CODE = (
    rf"(?:(?-i:{_AIRLINES.upper()})\d{{3,4}}{_CODE_END}|"
    rf"{_CODE_NAME}\s?(?:课|班|作业|考试|教室|[室房楼栋]|论文|会议))"
)
_ROLE_THEN_ACCOUNT = (
    r"(?P<prefix>(?:客服|主管|专员|安全员|管理员|经理|助理|导师|➕|(?<![A-Za-z0-9])t(?=\s*[:：]))"
    # *+ 是吃进去就不吐出来：「客服」后面跟着几千个换行时，来回试空白会卡住几十秒
    rf"\s*+(?:[:：_-]\s*+)?){_START}(?!{_NAMED_CODE}|{_PRODUCT}|[a-z]\d{{2}}(?:pro|max|plus|ultra)|"
    r"(?:level|room|class|lesson|unit|order|error|port|server|localhost)\d{1,5}(?![A-Za-z0-9_]))"
    rf"{_HANDLE_WITH_DIGIT}"
)

# 手机号。隔开的写法、汉字写的都算；点隔开的像小数，另有一条规则，要两处都是点
_DIGIT = rf"[\d{CHINESE_DIGITS}①-⑨⓪]"
_MOBILE_HEAD = r"[1一幺壹①]"
_MOBILE_SECOND = r"[3-9三四五六七八九叁肆伍陆柒捌玖③-⑨]"
_GAP = rf"[{NUMBER_GAPS}]{{1,3}}"
_COUNTRY = rf"(?:(?:\+|00)?86(?:{_GAP})?)?"
# 「150/2000/3000」「15000~200000」是几个价格：每一段都是整数，或者 9 结尾
_PRICES = rf"(?:\d*(?:[058]0|[389]9)(?:{_GAP}|(?!\d))){{2,4}}(?!\d)"
_MOBILE = (
    rf"(?<!\d){_COUNTRY}(?!{_PRICES}){_MOBILE_HEAD}{_MOBILE_SECOND}(?:"
    rf"{_DIGIT}(?:{_GAP})?{_DIGIT}{{4}}(?:{_GAP})?{_DIGIT}{{4}}|"
    # 从中间断成两截的：4+7、5+6、6+5
    rf"{_DIGIT}{{2}}{_GAP}{_DIGIT}{{7}}|{_DIGIT}{{3}}{_GAP}{_DIGIT}{{6}}|{_DIGIT}{{4}}{_GAP}{_DIGIT}{{5}}"
    r")(?!\d)"
)
_ANY_GAP = rf"[.{NUMBER_GAPS}]{{0,3}}"
# 前面写明了是电话的，怎么隔开都遮
_LABELED_MOBILE = (
    r"(?P<prefix>(?:手机号码?|电话号?码?|致电|拨打|同号)(?:\s*[:：_-]|[是为])?\s*)"
    rf"{_MOBILE_HEAD}{_ANY_GAP}{_MOBILE_SECOND}(?:{_ANY_GAP}{_DIGIT}){{9}}(?!{_ANY_GAP}\d)"
)

# 网址后面常常紧跟着「加微信」「进群」，网址要在这里停住，后面的账号才轮得到下一条规则
_URL_STOP = (
    r"(?:(?<=[\u4e00-\u9fff])(?:qq|vx|wx|tg|v信)|[账帐]号|卡号|银行卡|身份证|"
    r"[\u4e00-\u9fff]\d{3,4}[\s-]\d{4}|"
    r"qq号?(?:\s{1,3}|\s{0,3}[:：]\s{0,3})\d{5}|[群裙]\s{0,3}[:：]?\s{0,3}\d{5}|"
    # 「/联系我们/x」「/手机版/x」是网址里的一段路径，不停
    r"(?:(?<!/)|(?![\u4e00-\u9fff]{1,9}[/?=]))"
    r"(?:[加+]?微信|加[vVqQ扣]|企鹅|电话|手机|电报|飞机|[加进][群裙]|[群裙]号|客服|联系)|"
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
    rf"{_START}[@OQ]?(?!{APP_WORD}(?:\b|[_-]))"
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
    # QQ 开头的留给后面的规则，那里分得清版本号和年份
    r"(?!Q[1-4]-(?:Q[1-4]|20\d\d)(?![A-Za-z0-9])|Office|OnePlus|OPPO|Oracle|QQ)"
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
        _keep_prefix,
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
    # 只认英文字符：「hr@example.com或li@example.cn」是两个邮箱，中间的「或」不属于任何一个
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
            # 「zhang.wei_88」其实是账号，后面连着的也要遮
            r"(?:[_-]?[A-Za-z0-9][A-Za-z0-9_-]*)?"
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
        _keep_prefix,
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
    # +86 的手机号留给下面：「+86 138… 139…」是两个号，这一条会从第二个号中间断开
    (
        re.compile(r"(?<!UTC)(?<!GMT)\+(?!86[\s-]*1[3-9])\d{1,3}(?:[\s-]*\d){7,14}"),
        "phone",
        "****",
    ),
    # 前后都不能再连着数字：订单号、快递单号里也会碰巧有一段 1 开头的 11 位数
    (
        re.compile(
            rf"(?<!\d){_COUNTRY}1[3-9]\d[\s-]?\d{{4}}[\s-]?\d{{4}}(?!\d)|{_MOBILE}|"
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
        _keep_prefix,
    ),
    (re.compile(_LABELED_MOBILE), "phone", _keep_prefix),
    # 138.0013.8000、（138）0013-8000
    (
        re.compile(
            r"(?<![\d.])(?:\+?86[\s.-]*)?(?:1[3-9]\d\.\d{4}\.\d{4}(?![\d.])|"
            r"[（(]1[3-9]\d[）)][\s.-]?\d{4}[\s.-]?\d{4})"
        ),
        "phone",
        "****",
    ),
    (
        re.compile(
            rf"{_COUNTRY}{_MOBILE_HEAD}[{NUMBER_GAPS}]+{_MOBILE_SECOND}(?:[{NUMBER_GAPS}]+{_DIGIT}){{9}}"
        ),
        "phone",
        "****",
    ),
    # 座机和 400 电话。「上课时间 0800-0950 1010」不是，所以中间隔开时后半段要以 2 到 9 开头
    (
        re.compile(
            r"(?<![A-Za-z0-9.-])(?:0\d{2,3}[\s-]?|[（(]0\d{2,3}[）)]\s?)"
            r"(?:\d{7,8}|[2-9]\d{2,3}[\s-]\d{4})(?![A-Za-z0-9])|"
            # 「4001234567元」是钱。金额抄进实体时中间会空一格，所以隔着空格的也算
            rf"(?<![A-Za-z0-9.-])[48]00-?\d{{3}}-?\d{{4}}(?![A-Za-z0-9-]|\s?{YUAN})"
        ),
        "phone",
        "****",
    ),
    (re.compile(r"(?<!\d)1\d{10}(?!\d)"), "phone", "****"),
    (
        re.compile(
            # 一整串数字的，后面写着「元」「人」也是群号
            rf"(?P<prefix>{_GROUP_LABEL}{_SEP})(?:\d{{6,}}|{_START}(?:{_SPACED_NUMBER}|{_CHINESE_NUMBER}))",
            re.IGNORECASE,
        ),
        "group",
        _keep_prefix,
    ),
    # 「QQ 728 451 903」「QQ 三三四五六七八九」：空了格的、用汉字写的
    (
        re.compile(
            rf"(?P<prefix>(?:{ACCOUNT_WORD}|{CHAT_APP_LABEL}|{ADD_Q_LABEL}|{_WEI}(?=\D{{0,3}}\d)){_SEP}){_START}"
            rf"(?:{_SPACED_NUMBER}|{_CHINESE_NUMBER})",
            re.IGNORECASE,
        ),
        "account",
        _keep_prefix,
    ),
    # 「微信 xiao mei 8899」。QQ 号没有字母，「Q：Windows 11 怎么装」是在提问
    (
        re.compile(
            rf"(?P<prefix>(?:{ACCOUNT_WORD}|{CHAT_APP_LABEL}){_SEP}){_START}{_SPACED_HANDLE}",
            re.IGNORECASE,
        ),
        "account",
        _keep_prefix,
    ),
    (re.compile(_ACCOUNT_THEN_ADD_ME, re.IGNORECASE), "account", "****"),
    (
        re.compile(
            rf"(?P<prefix>(?=[微扣wvqt用账帐登]){ACCOUNT_WORD}"
            # 「微信是abc123」「微信（abc123）」也算；「QQ是腾讯的」「微信（WeChat）」后面没有数字，不算
            rf"(?:{_POINTER}|\s*[:：_-]|@|(?:[是为](?:\s*[:：])?|(?:\s*[:：])?\s*[（(【「“])"
            rf"(?=\s*(?:[A-Za-z][A-Za-z-]*[_\d]|\d{{5,12}}(?!\d))))?\s*{_LIST_MARK})"
            rf"{_START}[A-Za-z0-9._-]{{3,32}}",
            re.IGNORECASE,
        ),
        "account",
        _keep_prefix,
    ),
    (
        re.compile(CHAT_APP_ACCOUNT, re.IGNORECASE),
        "account",
        _mask_chat_app_account,
    ),
    (re.compile(_ROLE_THEN_ACCOUNT, re.IGNORECASE), "account", _keep_prefix),
    (
        re.compile(
            r"(?<![A-Za-z0-9_*])"
            rf"(?P<prefix>(?:wx|qq|tg|telegram)[_-]?){_START}"
            # 「wx12****56」是送来时就打过码的，露着的开头再短也遮：wx****56
            r"(?:[A-Za-z0-9_]{3,24}(?![A-Za-z0-9_*])|[A-Za-z0-9_]{1,24}(?=\*\*))",
            re.IGNORECASE,
        ),
        "account",
        _keep_prefix,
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
    (LONG_MENTION_LIKE_TOKEN_RE, "account", "****"),
    *SENSITIVE_RULES[:_FIRST_PHONE],
    _HALF_MASKED_PHONE,
    *SENSITIVE_RULES[_FIRST_PHONE:],
)

SENSITIVE_PATTERNS = (
    LONG_MENTION_LIKE_TOKEN_RE,
    *(pattern for pattern, _, _ in SENSITIVE_RULES),
)
MASK = "****"
_STARS_RE = re.compile(r"\*{2,}")
_NEXT_THING_RE = re.compile(rf"\s++{_NOT_ACCOUNT}", re.IGNORECASE)
_EMAIL_DOMAIN_RE = re.compile(r"@[\w-]+(?:\.[\w-]+)+", re.ASCII)


def contains_unmasked_sensitive_value(value: object) -> bool:
    if isinstance(value, str):
        text = _half_width(CodedText(visible_text(value)).plain)
        return any(pattern.search(text) for pattern in SENSITIVE_PATTERNS)
    if isinstance(value, dict):
        return any(contains_unmasked_sensitive_value(item) for item in value.values())
    if isinstance(value, list):
        return any(contains_unmasked_sensitive_value(item) for item in value)
    return False


def mask_sensitive_text(value: str, code_of: CodeOf | None = None) -> str:
    masked, _ = mask_sensitive_text_with_flags(value, code_of)
    return masked


def mask_sensitive_text_with_flags(
    value: str, code_of: CodeOf | None = None
) -> tuple[str, list[str]]:
    """给了 code_of 就在星号后面加代号，见 pseudonym.py。已经有的代号原样留着。"""
    masked, flags = _mask_once(visible_text(value), code_of)
    while code_of is not None:
        # 代号和后面的字之间要空一格，偶尔会让后面的字重新像个账号。遮到不再变为止
        again, more_flags = _mask_once(masked, code_of)
        if again == masked:
            break
        masked = again
        flags += [flag for flag in more_flags if flag not in flags]
    return masked, flags


def _mask_once(value: str, code_of: CodeOf | None) -> tuple[str, list[str]]:
    text = CodedText(value)
    plain = _half_width(text.plain)
    spans, flags = find_sensitive_spans(plain)
    spans = _merge_spans(spans, touching=code_of is not None)
    pieces: list[str] = []
    done = 0
    for start, end in spans:
        code = _code_at(plain, start, end, code_of) if code_of is not None else ""
        following = plain[end : end + 1]
        pieces += [text.slice(done, start), MASK, code, gap_after(code, following)]
        done = end
    return "".join([*pieces, text.slice(done, len(plain))]), flags


def _code_at(text: str, start: int, end: int, code_of: CodeOf) -> str:
    # 有的邮箱只遮了 @ 前面，算代号要看整个地址
    if domain := _EMAIL_DOMAIN_RE.match(text, end):
        end = domain.end()
    # 「群号 728 451 903 8点开讲」：后面另起了一个时间，号到这里就完整了
    after = "" if _NEXT_THING_RE.match(text, end) else text[end : end + 12]
    secret = whole_secret(text[max(0, start - 12) : start], text[start:end], after)
    return code_of(secret) if secret else ""


def find_sensitive_spans(value: str) -> tuple[list[tuple[int, int]], list[str]]:
    """按顺序套用每条规则，返回原文里哪几段要遮，以及碰到了哪几类。

    后面的规则看到的是前面遮过的文字，所以边遮边记：现在的每个字对应原文哪里。
    """
    text = _half_width(value)
    starts, ends = list(range(len(value))), list(range(1, len(value) + 1))
    spans: list[tuple[int, int]] = []
    flags: list[str] = []
    for pattern, flag, replacement in REDACTION_RULES:
        matches = list(pattern.finditer(text))
        if matches and flag not in flags:
            flags.append(flag)
        # 从后往前换，前面的位置就不会变
        for match in reversed(matches):
            shown = replacement(match) if callable(replacement) else replacement
            # 「kefu****88」送来时就打过码，遮掉露着的开头以后，和后面原有的星号并成一段
            stars = _STARS_RE.match(text, match.end())
            # 换上去的总是「原样留下的开头」加 ****
            hidden = slice(
                match.start() + len(shown) - len(MASK), stars.end() if stars else match.end()
            )
            span = (starts[hidden.start], ends[hidden.stop - 1])
            spans.append(span)
            text = text[: hidden.start] + MASK + text[hidden.stop :]
            starts[hidden] = [span[0]] * len(MASK)
            ends[hidden] = [span[1]] * len(MASK)
    return spans, flags


def _merge_spans(spans: list[tuple[int, int]], *, touching: bool) -> list[tuple[int, int]]:
    """后面的规则可能把前面遮过的一段又包进去，只留最外面的。

    touching：两段紧挨着、中间没有别的字，是同一个号被分两次遮掉的，也并成一段。
    """
    merged: list[tuple[int, int]] = []
    for start, end in sorted(spans):
        if merged and (start < merged[-1][1] or touching and start == merged[-1][1]):
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged
