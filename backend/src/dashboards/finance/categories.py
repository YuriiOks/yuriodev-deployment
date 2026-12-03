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
4. when the provider gave no usable code (an aggregator's lines have none), the broader merchant
   table (`EXTENDED_RULES`: supermarkets, fast food, ride-hailing, utilities, marketplaces, hotels
   and more; a "PROVIDER*MERCHANT" prefix is looked through) decides for money going out;
5. money in (a positive amount) that nothing else explains is `income`; anything unknown is
   `other`.

Also: a line whose counterparty or description holds one of the owner's own names
(`set_owner_names`, from the `FINANCE_OWNER_NAMES` setting) is `transfers`; bank charges are `fees`;
a currency conversion between own pockets is `transfers`; schools and tuition are `education`.
The owner's rules per payee (`finance.category_rule`, matched by `transaction.payee_key`) and the
per-transaction override sit above all of this, in the effective category a page shows: per-
transaction override, then owner rule, then the category worked out here.

An owner override is a second column (`category_override`), never written by a collector, so a
re-import keeps it; the category a page shows is the override when there is one. A rule per
counterparty can later fill the same column.
"""

import re
from collections.abc import Sequence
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
    "fees",
    "education",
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
    (8211, 8299, "education"),  # schools, colleges, tutoring and other education
    (4722, 4722, "entertainment"),  # travel agencies
    (3501, 3999, "entertainment"),  # hotel and motel chains (their own codes)
    (7011, 7011, "entertainment"),  # lodging: hotels
)


# (category, phrases): the first rule with a phrase in the merchant's name wins, so a specific
# one goes before a general one ("tesco mobile" before "tesco", "uber eats" before "uber").
# Phrases are lower-case words and match whole words only ("ee" is not found in "Greenfield").
MERCHANT_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    # bank charges first: nothing else may claim "interest" or "fee" lines
    (
        "fees",
        (
            "overdraft interest",
            "od interest",
            "od int",
            "od fee",
            "od charge",
            "overdraft fee",
            "overdraft charge",
            "arranged overdraft",
            "unarranged overdraft",
            "unauthorised overdraft",
            "interest charged",
            "interest charge",
            "debit interest",
            "credit interest charged",
            "over limit fee",
            "overlimit fee",
            "late payment fee",
            "late fee",
            "returned payment fee",
            "unpaid item fee",
            "monthly account fee",
            "monthly fee",
            "account fee",
            "annual fee",
            "annual account fee",
            "bank charges",
            "service charge",
            "maintenance fee",
            "foreign transaction fee",
            "non sterling transaction fee",
            "non sterling transaction",
            "cash advance fee",
            "atm fee",
        ),
    ),
    # a conversion between the owner's own pockets is not spending
    (
        "transfers",
        (
            "currency conversion",
            "currency exchange",
            "balance conversion",
            "fx conversion",
            "converted to",
            "converted from",
            "exchanged to",
            "exchanged from",
        ),
    ),
    (
        "education",
        (
            "udemy",
            "coursera",
            "edx",
            "open university",
            "tuition",
            "school fees",
            "nursery",
            "university",
            "college",
            "academy",
            "tutor",
            "tutoring",
            "kumon",
        ),
    ),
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


# The broader merchant table, read only when the provider gave no usable code (an aggregator's
# lines have none): after the bank's own label, before "other". Same matching as MERCHANT_RULES.
EXTENDED_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "eating_out",
        (
            "mcdonalds",
            "mcdonald s",
            "kfc",
            "burger king",
            "subway",
            "greggs",
            "pret a manger",
            "pret",
            "starbucks",
            "costa coffee",
            "costa",
            "caffe nero",
            "nando s",
            "nandos",
            "pizza hut",
            "dominos",
            "domino s",
            "pizza express",
            "five guys",
            "wagamama",
            "itsu",
            "leon",
            "wasabi",
            "wetherspoon",
            "wetherspoons",
            "zizzi",
            "prezzo",
            "gails",
            "gail s",
            "tim hortons",
            "doordash",
            "grubhub",
            "papa johns",
            "taco bell",
            "tortilla",
            "honest burgers",
        ),
    ),
    (
        "groceries",
        (
            "m s food",
            "marks spencer food",
            "marks and spencer food",
            "spar",
            "budgens",
            "londis",
            "nisa",
            "farmfoods",
            "booths",
            "costco",
            "whole foods",
            "co op",
            "coop",
            "morrisons daily",
            "premier express",
            "food hall",
        ),
    ),
    (
        "transport",
        (
            "lyft",
            "free now",
            "freenow",
            "grab",
            "gett",
            "oyster",
            "northern rail",
            "southeastern",
            "southern rail",
            "thameslink",
            "greater anglia",
            "crosscountry",
            "scotrail",
            "transpennine",
            "c2c",
            "great western railway",
            "eurostar",
            "national express",
            "megabus",
            "flixbus",
            "stagecoach",
            "arriva",
            "first bus",
            "lime",
            "voi",
            "santander cycles",
            "shell",
            "bp",
            "esso",
            "texaco",
            "q park",
            "ncp",
            "ringgo",
            "paybyphone",
            "congestion charge",
            "dart charge",
            "ulez",
            "british airways",
            "virgin atlantic",
            "jet2",
            "wizz air",
            "lufthansa",
        ),
    ),
    (
        "housing_utilities",
        (
            "shell energy",
            "so energy",
            "utility warehouse",
            "sse",
            "affinity water",
            "south east water",
            "wessex water",
            "northumbrian water",
            "now broadband",
            "zen internet",
            "lebara",
            "smarty",
            "id mobile",
        ),
    ),
    (
        "subscriptions",
        (
            "apple tv",
            "paramount",
            "discovery plus",
            "dazn",
            "kindle unlimited",
            "duolingo",
            "headspace",
            "strava",
            "peloton",
            "the times",
            "guardian",
            "economist",
            "substack",
            "twitch",
            "dropbox",
        ),
    ),
    (
        "health",
        (
            "puregym",
            "the gym group",
            "david lloyd",
            "virgin active",
            "anytime fitness",
            "lloyds pharmacy",
            "well pharmacy",
            "day lewis",
            "optical express",
            "vision express",
        ),
    ),
    (
        "entertainment",
        (
            "odeon",
            "vue cinema",
            "cineworld",
            "everyman",
            "picturehouse",
            "ticketmaster",
            "see tickets",
            "eventbrite",
            "steam",
            "playstation",
            "xbox",
            "nintendo",
            "booking com",
            "airbnb",
            "expedia",
            "skyscanner",
            "trip com",
            "hotels com",
            "travelodge",
            "premier inn",
            "hilton",
            "marriott",
            "hostelworld",
            "lastminute",
        ),
    ),
    (
        "shopping",
        (
            "amazon",
            "amzn",
            "ebay",
            "etsy",
            "argos",
            "ikea",
            "john lewis",
            "marks spencer",
            "marks and spencer",
            "primark",
            "h m",
            "zara",
            "uniqlo",
            "asos",
            "currys",
            "apple store",
            "b q",
            "screwfix",
            "wickes",
            "homebase",
            "tk maxx",
            "sports direct",
            "jd sports",
            "decathlon",
            "vinted",
            "temu",
            "shein",
            "aliexpress",
            "very co uk",
            "ao com",
            "wilko",
            "poundland",
            "the range",
            "dunelm",
            "waterstones",
            "whsmith",
            "hobbycraft",
            "lego",
        ),
    ),
)

# A payment processor's prefix in "PROVIDER*MERCHANT" and what the part after it decides. The
# instalment providers (their own line is a repayment: debt) buy goods when a merchant follows.
PREFIX = re.compile(r"^\s*([A-Za-z][A-Za-z0-9 ]{1,15}?)\s*\*\s*(.+)$")
INSTALMENT_PREFIXES = frozenset({"klarna", "clearpay", "afterpay", "zilch", "laybuy", "openpay"})
PROCESSOR_PREFIXES = frozenset(
    {"paypal", "pp", "sq", "sumup", "zettle", "izettle", "stripe", "ps", "tst", "dnh"}
)


def _compile(
    rules: tuple[tuple[str, tuple[str, ...]], ...],
) -> tuple[tuple[str, tuple[str, ...]], ...]:
    return tuple(
        (category, tuple(_words(phrase) for phrase in phrases)) for category, phrases in rules
    )


_COMPILED = _compile(MERCHANT_RULES)
_COMPILED_EXTENDED = _compile(EXTENDED_RULES)


def _first(table: tuple[tuple[str, tuple[str, ...]], ...], words: str) -> str | None:
    for category, phrases in table:
        if any(phrase in words for phrase in phrases):
            return category
    return None


def category_from_merchant(name: str | None) -> str | None:
    """The category a well-known merchant's name says (the curated table), or None. A name in the
    "PROVIDER*MERCHANT" pattern is read by the merchant after the prefix when that is known; an
    instalment provider followed by a merchant that is not known is `shopping`."""
    if not name:
        return None
    match = PREFIX.match(name)
    if match:
        prefix = " ".join(re.findall(r"[a-z0-9]+", match.group(1).lower()))
        after = _words(match.group(2))
        known = _first(_COMPILED, after) or _first(_COMPILED_EXTENDED, after)
        if known is not None:
            return known
        if prefix in INSTALMENT_PREFIXES:
            return "shopping"
    return _first(_COMPILED, _words(name))


def category_from_extended(name: str | None) -> str | None:
    """The broader table, for a line the provider gave no code for. Whole words only, a prefix
    like `PAYPAL *` is looked through, and a store number or a city after the name is ignored."""
    if not name:
        return None
    match = PREFIX.match(name)
    if match and " ".join(re.findall(r"[a-z0-9]+", match.group(1).lower())) in PROCESSOR_PREFIXES:
        name = match.group(2)
    return _first(_COMPILED_EXTENDED, _words(name))


# The owner's own names (from the `FINANCE_OWNER_NAMES` setting, never in code): a payment whose
# counterparty or description holds one of them as whole words is a move between his own accounts.
_OWN_NAMES: list[str] = []


def set_owner_names(names: Sequence[str]) -> None:
    """Install the owner's names and the ways a bank writes them (as `_words` reads them): the
    full name, first initial and surname ("J EXAMPLE"), surname and initial, surname and first
    name. A name of one word, or one too short to be a name, is dropped. Called once at startup
    from the settings, and by tests."""
    found: list[str] = []
    for name in names:
        words = re.findall(r"[a-z0-9]+", name.lower())
        if len(words) < 2:
            continue
        first, last = words[0], words[-1]
        for variant in (words, [first[0], last], [last, first[0]], [last, first]):
            text = " " + " ".join(variant) + " "
            if len(text.strip()) > 4 and text not in found:
                found.append(text)
    _OWN_NAMES[:] = found


def is_own_name(*texts: str | None) -> bool:
    """True when any of the texts holds one of the owner's names as whole words."""
    if not _OWN_NAMES:
        return False
    for value in texts:
        if value:
            words = _words(value)
            if any(name in words for name in _OWN_NAMES):
                return True
    return False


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


def second_name(counterparty: str | None, description: str | None) -> str | None:
    """The text the rules read after `merchant_name`: the description, when there is a
    counterparty and the two differ. An aggregator's "merchant" is often a cleaned or generic
    label while the description holds the name that says what was paid, so both are read."""
    return description if counterparty and description and description != counterparty else None


def categorize(
    provider: str,
    code: str | None,
    amount: int,
    internal: bool,
    merchant: str | None = None,
    also: str | None = None,
) -> str:
    """The category of a transaction (see the module's rules). `code` is the provider's raw one:
    Monzo's category name, or a card payment's merchant category code; `merchant` is the name the
    rules read (`merchant_name`) and `also` a second text read after it (`second_name`). Only money
    going out is sorted by name."""
    names = [name for name in (merchant, also) if name]
    if internal or is_own_name(*names):
        return "transfers"
    if amount < 0:
        for name in names:
            if (named := category_from_merchant(name)) is not None:
                return named
    found = category_from_provider(provider, code)
    if found is None or found == "other" or (found == "transfers_out" and amount > 0):
        if amount < 0:
            for name in names:
                if (broad := category_from_extended(name)) is not None:
                    return broad  # no usable bank code: the broader table has the last word
        return "income" if amount > 0 else "other"
    return found
