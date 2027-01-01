import pytest

from backend.core.amounts import split_price_lists


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("档位50,100,200元", "档位50、100、200元"),
        ("档位100,200,500元", "档位100、200、500元"),
        ("编号101,205,309元", "编号101,205,309元"),
        ("余额500,300,100元", "余额500,300,100元"),
        ("合同金额260,800元", "合同金额260,800元"),
        ("车价¥100,200,500", "车价¥100,200,500"),
        ("奖金1,234,567元", "奖金1,234,567元"),
    ],
)
def test_only_three_or_more_rising_round_numbers_count_as_a_price_list(
    text: str, expected: str
) -> None:
    assert split_price_lists(text) == expected
