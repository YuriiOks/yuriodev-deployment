"""The figures of one body-composition measurement and the range each may take.

Shared by the table (`models.BodyComposition`), the request and response shapes and the tests, so
the three never drift apart. Every figure is a whole number, never a float: a mass is grams
(`_g`), a share is per-mille (`_pm`, 224 is 22.4 percent), the skeletal muscle index and the
waist-to-hip ratio are hundredths (`_x100`, 7.45 is 745, 0.86 is 86), the rest are counts. The
migration `dashboards_0040` writes the same ranges out by hand (a migration never imports the
app), keep them in step.
"""

SEGMENTS = ("left_arm", "right_arm", "trunk", "left_leg", "right_leg")

# name -> (lowest, highest), both included. The weight has the body-weight log's own range.
RANGES: dict[str, tuple[int, int]] = {
    "weight_g": (20_000, 500_000),
    "fat_mass_g": (0, 300_000),
    "fat_pm": (0, 1000),
    "skeletal_muscle_g": (0, 200_000),
    "muscle_g": (0, 300_000),
    "fat_free_g": (0, 450_000),
    "water_g": (0, 300_000),
    "protein_g": (0, 100_000),
    "bone_g": (0, 20_000),
    "visceral_fat": (0, 100),
    "bmr_kcal": (300, 10_000),
    "subcutaneous_fat_pm": (0, 1000),
    "smi_x100": (0, 3000),
    "metabolic_age": (1, 120),
    "whr_x100": (30, 200),
    "score": (0, 100),
}
for _segment in SEGMENTS:
    RANGES[f"{_segment}_fat_g"] = (0, 100_000)
    RANGES[f"{_segment}_muscle_g"] = (0, 200_000)

FIELDS = tuple(RANGES)
