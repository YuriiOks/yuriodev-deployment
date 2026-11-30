"""One small set of spending categories for every provider.

Every transaction gets one of `CATEGORIES`, worked out from what the provider says (Monzo's own
category, or the ISO 18245 merchant category code of a card payment for Monobank) and kept next to
the raw code (`category_code`), which is never thrown away. The rules, in order:

1. a transfer between the owner's own accounts and pots is `transfers`, whatever the provider says
   (and the reports leave internal transfers out of spending altogether);
2. money going out to a well-known kind of merchant is sorted by name (`MERCHANT_RULES`: buy-now-
   pay-later providers, health insurers and pharmacies, streaming and software subscriptions,
   supermarkets, ride-hailing and rail, council tax, energy, water, broadband and mobile) before
   the provider's label is looked at, because a bank's own category is coarse (Monzo's "bills"
   holds a health insurer, an instalment plan and a council tax alike);
3. otherwise the provider's own label or code decides, through the tables below; a money-transfer
   code (MCC 4829, 6538-6540) is `transfers_out` when money leaves (a payment to another person:
   it is spending) and `income` when money arrives; a provider that cannot tell a card-to-card move
   between the owner's own accounts from that (Monobank) has the pair found afterwards
   (`maintenance.pair_own_transfers`), which makes both legs internal, so `transfers`;
4. money in (a positive amount) that nothing else explains is `income`; anything unknown is
   `other`.

An owner override is a second column (`category_override`), never written by a collector, so a
re-import keeps it; the category a page shows is the override when there is one. A rule per
counterparty can later fill the same column.
"""

import re
from typing import Literal, get_args

Category = Literal[
    "housing_utilities",
    "groceries",
    "eating_out",
    "transport",
    "subscriptions",
    "health",
    "shopping",
    "entertainment",
    "debt",
    "income",
    "transfers",
    "transfers_out",
    "cash",
    "other",
]
CATEGORIES: tuple[str, ...] = get_args(Category)
# A positive line in one of these is a refund: netted off the category's spending (never below
# 0), not income. Income, own-account moves and money sent to people are not refundable.
REFUNDABLE = frozenset(CATEGORIES) - {"income", "transfers", "transfers_out"}

# Monzo's categories (https://docs.monzo.com/, transactions) and the newer ones seen in use.
MONZO_CATEGORIES = {
    "general": "other",
    "eating_out": "eating_out",
    "expenses": "other",
    "transport": "transport",
    "cash": "cash",
    # "bills" is a grab bag (insurance, instalment plans, subscriptions, phone, rent): sent whole
    # to housing it put a health insurer there. The known utilities are caught by MERCHANT_RULES.
    "bills": "other",
    "entertainment": "entertainment",
    "shopping": "shopping",
    "holidays": "entertainment",
    "groceries": "groceries",
    "mondo": "transfers_out",  # a top-up from another bank: out is spending, in is income
    "personal_care": "health",
    "gifts": "shopping",
    "charity": "other",
    "family": "other",
    "finances": "debt",
    "savings": "transfers_out",  # a real pot move is flagged internal by the provider
    "income": "income",
}

# Starling's `spendingCategory` (https://api.starlingbank.com/api/openapi.json) and Wise's activity
# `type` (https://docs.wise.com/api-reference/legacy/activity/activitylist). The column
# `category_code` holds 16 characters, so the keys are cut to 16 too: a re-run of the rules from
# the stored code (`maintenance.recompute_categories`) must find the same entry.
STARLING_CATEGORIES = {
    key[:16]: value
    for key, value in {
        "EATING_OUT": "eating_out",
        "COFFEE": "eating_out",
        "DRINKS": "eating_out",
        "TAKEAWAY": "eating_out",
        "GROCERIES": "groceries",
        "TRANSPORT": "transport",
        "TAXI": "transport",
        "CAR": "transport",
        "FUEL": "transport",
        "BIKE": "transport",
        "SUBSCRIPTIONS": "subscriptions",
        "MEDICAL": "health",
        "PERSONAL_CARE": "health",
        "WELLBEING": "health",
        "FITNESS": "health",
        "SHOPPING": "shopping",
        "CLOTHES": "shopping",
        "GIFTS": "shopping",
        "IMPULSE_BUY": "shopping",
        "TREATS": "shopping",
        "PETS": "shopping",
        "ENTERTAINMENT": "entertainment",
        "HOLIDAYS": "entertainment",
        "GAMING": "entertainment",
        "HOBBY": "entertainment",
        "GAMBLING": "entertainment",
        "CELEBRATION": "entertainment",
        "WEDDING": "entertainment",
        "BUCKET_LIST": "entertainment",
        "MORTGAGE": "housing_utilities",
        "RENT": "housing_utilities",
        "HOME": "housing_utilities",
        "INSURANCE": "housing_utilities",
        "MAINTENANCE_AND_REPAIRS": "housing_utilities",
        "DIY": "housing_utilities",
        "GARDEN": "housing_utilities",
        "DEBT_REPAYMENT": "debt",
        "INCOME": "income",
        "REVENUE": "income",
        "OTHER_INCOME": "income",
        "CASH": "cash",
        "PERSONAL_TRANSFERS": "transfers_out",
        "PAYMENTS": "transfers_out",
        "SAVING": "transfers_out",
        "INVESTMENTS": "transfers_out",
    }.items()
}
WISE_TYPES = {
    key[:16]: value
    for key, value in {
        "CASH_WITHDRAWAL": "cash",
        "BALANCE_INTEREST": "income",
        "BALANCE_CASHBACK": "income",
        "CARD_CASHBACK": "income",
        "REWARD": "income",
        "FEE_REFUND": "income",
        "EXCESS_REFUND": "income",
        "BALANCE_DEPOSIT": "income",
        "TRANSFER": "transfers_out",
        "BATCH_TRANSFER": "transfers_out",
        "SCHEDULED_SEND_ORDER": "transfers_out",
        "CLAIMABLE_SEND_ORDER": "transfers_out",
    }.items()
}

# ISO 18245 merchant category codes: (first, last, category), the first range that matches wins.
MCC_RANGES: tuple[tuple[int, int, str], ...] = (
    (4814, 4814, "housing_utilities"),  # telecommunication services
    (4899, 4899, "subscriptions"),  # cable, satellite and other pay TV and radio
    (4900, 4900, "housing_utilities"),  # utilities
    (4829, 4829, "transfers_out"),  # money transfer: to a person, or between own cards (paired)
    (6538, 6540, "transfers_out"),  # money send, stored value load
    (6010, 6011, "cash"),  # financial institutions: manual cash, ATM
    (6012, 6012, "debt"),  # financial institutions: merchandise and services (loan payments)
    (6050, 6051, "cash"),  # quasi cash
    (6513, 6513, "housing_utilities"),  # real estate agents and managers: rent
    (4011, 4131, "transport"),  # railways, taxis, local transport, buses
    (4784, 4784, "transport"),  # tolls and bridge fees
    (5541, 5542, "transport"),  # service stations, fuel
    (7511, 7523, "transport"),  # truck stops, car rental, parking
    (7531, 7549, "transport"),  # auto body and repair, car wash, towing
    (5511, 5599, "transport"),  # car and motorcycle dealers, auto parts (fuel is above)
    (3000, 3350, "transport"),  # airlines (the carriers' own codes)
    (3351, 3441, "transport"),  # car rental companies (their own codes)
    (4511, 4511, "transport"),  # airlines and air carriers
    (5411, 5411, "groceries"),  # grocery stores and supermarkets
    (5422, 5499, "groceries"),  # meat, dairy, bakeries, miscellaneous food stores
    (5300, 5300, "groceries"),  # wholesale clubs
    (5811, 5814, "eating_out"),  # caterers, restaurants, bars, fast food
    (5921, 5921, "groceries"),  # package stores: beer, wine, liquor
    (5912, 5912, "health"),  # drug stores and pharmacies
    (8011, 8099, "health"),  # doctors, dentists, hospitals, medical services
    (7230, 7230, "health"),  # beauty and barber shops
    (7297, 7298, "health"),  # massage parlours, health and beauty spas
    (7832, 7841, "entertainment"),  # cinemas, video rental
    (7911, 7999, "entertainment"),  # amusement, recreation, sports
    (5815, 5815, "subscriptions"),  # digital media: books, movies, music
    (5816, 5816, "entertainment"),  # digital games
    (5817, 5818, "subscriptions"),  # digital applications and large digital goods
    (7399, 7399, "subscriptions"),  # business services (many online subscriptions)
    (5310, 5399, "shopping"),  # discount and department stores, general merchandise
    (5611, 5699, "shopping"),  # clothing
    (5712, 5735, "shopping"),  # furniture, appliances, electronics, music stores
    (5940, 5949, "shopping"),  # bicycle and sporting goods, books, jewellery, toys, gifts
    (5968, 5968, "subscriptions"),  # direct marketing: continuity and subscription merchants
    (5950, 5999, "shopping"),  # glassware, art, florists, pet shops, miscellaneous retail
    (5200, 5261, "shopping"),  # home supply and garden
    (4816, 4816, "subscriptions"),  # computer network and information services (hosting)
    (6300, 6300, "housing_utilities"),  # insurance sales and underwriting
    (8211, 8299, "other"),  # schools and education: no category of its own, said on purpose
    (4722, 4722, "entertainment"),  # travel agencies
    (3501, 3999, "entertainment"),  # hotel and motel chains (their own codes)
    (7011, 7011, "entertainment"),  # lodging: hotels
)


# (category, phrases): the first rule with a phrase in the merchant's name wins, so a specific
# one goes before a general one ("tesco mobile" before "tesco", "uber eats" before "uber").
# Phrases are lower-case words and match whole words only ("ee" is not found in "Greenfield").
MERCHANT_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "debt",
        (
            "clearpay",
            "afterpay",
            "klarna",
            "zilch",
            "laybuy",
            "openpay",
            "paypal pay in 3",
            "paypal payin3",
            "paypal pay in three",
            "pay in 3",
        ),
    ),
    # car hire before housing: "rent" is a whole word in "Enterprise Rent-A-Car"
    ("transport", ("enterprise rent a car", "hertz", "avis")),
    (
        "housing_utilities",
        (
            "tesco mobile",
            "sky mobile",
            "sky broadband",
            "council tax",
            "rent",
            "landlord",
            "letting agent",
            "british gas",
            "octopus energy",
            "edf",
            "eon next",
            "e on next",
            "scottish power",
            "ovo energy",
            "bulb energy",
            "thames water",
            "severn trent",
            "united utilities",
            "anglian water",
            "yorkshire water",
            "southern water",
            "welsh water",
            "bt broadband",
            "virgin media",
            "vodafone",
            "ee",
            "o2",
            "giffgaff",
            "talktalk",
            "plusnet",
            "hyperoptic",
            "community fibre",
            "tv licence",
            "tv licensing",
        ),
    ),
    (
        "eating_out",
        (
            "uber eats",
            "deliveroo",
            "just eat",
        ),
    ),
    (
        "transport",
        (
            "tfl",
            "transport for london",
            "trainline",
            "national rail",
            "lner",
            "avanti west coast",
            "gwr",
            "uber",
            "bolt",
            "addison lee",
            "ryanair",
            "easyjet",
        ),
    ),
    (
        "health",
        (
            "bupa",
            "axa health",
            "vitality health",
            "nhs",
            "boots",
            "superdrug",
            "pharmacy",
            "specsavers",
            "dentist",
            "dental",
        ),
    ),
    (
        "subscriptions",
        (
            "netflix",
            "spotify",
            "disney plus",
            "disneyplus",
            "now tv",
            "prime video",
            "amazon prime",
            "apple com bill",
            "itunes",
            "apple music",
            "icloud",
            "app store",
            "google play",
            "google one",
            "youtube premium",
            "audible",
            "microsoft 365",
            "adobe",
            "dropbox",
            "openai",
            "chatgpt",
            "anthropic",
            "claude ai",
            "hetzner",
            "linkedin",
            "zoom",
            "overleaf",
            "medium com",
            "telegram",
            "google workspace",
            "goodnotes",
            "nytimes",
            "figma",
            "slack",
            "jetbrains",
            "cursor",
            "digitalocean",
            "cloudflare",
            "github",
            "notion",
            "canva",
            "patreon",
            "1password",
            "nordvpn",
        ),
    ),
    (
        "groceries",
        (
            "tesco",
            "sainsbury s",
            "sainsburys",
            "asda",
            "aldi",
            "lidl",
            "morrisons",
            "waitrose",
            "ocado",
            "iceland",
            "co op food",
        ),
    ),
)


def _words(value: str) -> str:
    """The lower-case words of a name with one space between and around them: punctuation is a
    word break, so "PAYPAL *PAYIN3" is " paypal payin3 " and a phrase is found as whole words."""
    return " " + " ".join(re.findall(r"[a-z0-9]+", value.lower())) + " "


_COMPILED = tuple(
    (category, tuple(_words(phrase) for phrase in phrases)) for category, phrases in MERCHANT_RULES
)


def category_from_merchant(name: str | None) -> str | None:
    """The category a well-known merchant's name says, or None."""
    if not name:
        return None
    words = _words(name)
    for category, phrases in _COMPILED:
        if any(phrase in words for phrase in phrases):
            return category
    return None


def merchant_name(counterparty: str | None, description: str | None) -> str | None:
    """What the rules read: the counterparty when there is one, else the description. A payment
    to a person has the person's name as counterparty and a free-text reference as description,
    which must not decide anything."""
    return counterparty or description or None


def category_from_monzo(code: str | None) -> str | None:
    return MONZO_CATEGORIES.get(code) if code else None


def category_from_provider(provider: str, code: str | None) -> str | None:
    """The provider's own label or code, through its table."""
    if provider == "monzo":
        return category_from_monzo(code)
    if provider == "starling":
        return STARLING_CATEGORIES.get(code) if code else None
    if provider == "wise":
        return WISE_TYPES.get(code) if code else None
    return category_from_mcc(code)


def category_from_mcc(code: str | None) -> str | None:
    if not code or not code.isdigit():
        return None
    mcc = int(code)
    for first, last, category in MCC_RANGES:
        if first <= mcc <= last:
            return category
    return None


def categorize(
    provider: str, code: str | None, amount: int, internal: bool, merchant: str | None = None
) -> str:
    """The category of a transaction (see the module's rules). `code` is the provider's raw one:
    Monzo's category name, or a card payment's merchant category code; `merchant` is the name the
    rules read (`merchant_name`). Only money going out is sorted by name."""
    if internal:
        return "transfers"
    if amount < 0 and (named := category_from_merchant(merchant)) is not None:
        return named
    found = category_from_provider(provider, code)
    if found is None or found == "other" or (found == "transfers_out" and amount > 0):
        return "income" if amount > 0 else "other"
    return found
