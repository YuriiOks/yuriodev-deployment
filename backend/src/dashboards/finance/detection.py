"""Finding recurring charges in transaction lines, without a database and without any AI call.

The method is the one of the owner's original tracker: lines are grouped by a normalised merchant
name, the frequency comes from the average gap between a group's charges, and a confidence from 0
to 1 says how regular the group is. Money stays integer minor units; only the score is a float.
"""

import re
import statistics
from collections.abc import Sequence
from itertools import pairwise
from datetime import date
from typing import Literal

Frequency = Literal["weekly", "monthly", "quarterly", "yearly", "irregular"]

# Words a bank puts before the merchant; the longest first so "card payment to" beats "card".
PAYMENT_WORDS = (
    "card payment to",
    "direct debit to",
    "standing order to",
    "payment to",
    "mastercard",
    "purchase",
    "visa",
    "card",
    "pos",
    "dd",
)
# Payment services that put themselves in front of the merchant ("PAYPAL *Example").
SERVICE_PREFIXES = ("paypal", "sq", "sumup", "zettle", "izettle")
# Trailing country and place words a card terminal appends.
PLACE_WORDS = frozenset(
    {
        "gb",
        "gbr",
        "uk",
        "us",
        "usa",
        "ua",
        "ukr",
        "ie",
        "irl",
        "nl",
        "de",
        "fr",
        "es",
        "it",
        "pl",
        "london",
        "dublin",
        "kyiv",
        "kiev",
        "lviv",
        "amsterdam",
        "berlin",
        "paris",
    }
)
FREQUENCY_GAPS: tuple[tuple[float, float, Frequency], ...] = (
    (5, 9, "weekly"),
    (25, 35, "monthly"),
    (80, 100, "quarterly"),
    (350, 380, "yearly"),
)

_PAYMENT_WORD = re.compile(
    r"^(?:" + "|".join(re.escape(word) for word in PAYMENT_WORDS) + r")\b[\s:*-]*"
)
_SERVICE_PREFIX = re.compile(r"^(?:" + "|".join(SERVICE_PREFIXES) + r")\s*\*\s*")
_DATE = re.compile(r"\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b")
_STAR_SUFFIX = re.compile(r"\s*\*\s*\d+\s*$")
_PUNCTUATION = re.compile(r"[^\w ]+|_")
_REFERENCE = re.compile(r"#?\d{3,}")


def normalise_merchant(text: str | None) -> str:
    """A merchant name reduced to what stays the same from one charge to the next: lower-case,
    without leading payment words or a payment service's prefix, without dates, a `*1234`
    suffix, trailing reference numbers and trailing place or country words."""
    name = (text or "").casefold().strip()
    for _ in range(3):
        stripped = _SERVICE_PREFIX.sub("", _PAYMENT_WORD.sub("", name, count=1), count=1)
        if stripped == name:
            break
        name = stripped.strip()
    name = _STAR_SUFFIX.sub("", _DATE.sub(" ", name))
    tokens = _PUNCTUATION.sub(" ", name).split()
    while len(tokens) > 1 and (tokens[-1] in PLACE_WORDS or _REFERENCE.fullmatch(tokens[-1])):
        tokens.pop()
    return " ".join(tokens)


def frequency_of_gap(mean_gap: float) -> Frequency:
    for low, high, name in FREQUENCY_GAPS:
        if low <= mean_gap <= high:
            return name
    return "irregular"


def analyse(dates: Sequence[date], amounts: Sequence[int]) -> tuple[Frequency, float]:
    """The frequency and the confidence (0 to 1, two decimals) of a group of charges, `dates`
    ascending and `amounts` positive minor units of one currency, in the same order:
    0.3 x min(1, count / 6) + 0.3 x (1 - relative amount spread) + 0.3 x timing regularity
    (1 - stdev / mean of the gaps; 0.5 with one gap, 0 with none) + 0.1 when the frequency is
    regular."""
    gaps = [(later - earlier).days for earlier, later in pairwise(dates)]
    mean_gap = statistics.fmean(gaps) if gaps else 0.0
    frequency = frequency_of_gap(mean_gap) if gaps else "irregular"
    mean_amount = statistics.fmean(amounts)
    spread = statistics.pstdev(amounts) / mean_amount if mean_amount > 0 else 1.0
    if len(gaps) == 0:
        timing = 0.0
    elif len(gaps) == 1:
        timing = 0.5
    else:
        timing = max(0.0, 1 - statistics.pstdev(gaps) / mean_gap) if mean_gap > 0 else 0.0
    score = (
        0.3 * min(1.0, len(amounts) / 6)
        + 0.3 * max(0.0, 1 - spread)
        + 0.3 * timing
        + (0.1 if frequency != "irregular" else 0.0)
    )
    return frequency, round(min(score, 1.0), 2)
