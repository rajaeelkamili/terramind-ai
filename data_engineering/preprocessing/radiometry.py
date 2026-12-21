"""Which radiometric offset do the pixels of a Sentinel-2 L2A scene still carry?

Since processing baseline 04.00 ESA stores ``DN = 10000 × reflectance + 1000``, so readers must add -0.1.
Archives differ, and their metadata does not settle it (checked 16 Dec 2026):

* Microsoft Planetary Computer keeps the +1000: the offset must be applied.
* Earth Search (``sentinel-cogs``) has already removed it, yet still declares ``offset: -0.1`` in
  ``raster:bands``. Applying that value subtracts the offset twice, which darkens every band and
  inflates normalized-difference indices. Its ``earthsearch:boa_offset_applied`` flag is right when it
  says true, but says false for scenes whose offset is gone (e.g. S2A_30STE_20220715_0_L2A).

The pixels therefore decide. The statistic is the 0.1th percentile of the blue band over the whole scene:
over the 117 Moroccan Earth Search scenes used by the pipelines it lies between 195 and 1000 without the
offset, which would be 1195 to 2000 with it. Anything that stays undecided raises instead of guessing.
"""

from __future__ import annotations

REMOVED_BELOW = 900.0  # darker than this: the +1000 cannot be there any more
PRESENT_ABOVE = 1150.0  # brighter than this: compatible with the +1000 still being there


class RadiometricOffsetError(RuntimeError):
    """The offset of a scene cannot be established. Deliberately not a ValueError/OSError: the ingestion skips
    unreadable scenes, but must stop on this one."""


def resolve_boa_offset(
    scene: str, declared: float, flag_removed: bool | None, dark_dn: float | None
) -> float:
    """Offset to add to ``DN × scale`` (0.0 when the archive already removed it).

    ``declared``: offset announced by the catalogue; ``flag_removed``: the archive's own statement, if any;
    ``dark_dn``: 0.1th percentile of the scene's non-zero blue DN (only needed when ``declared`` is not 0).
    """
    if not declared:  # baseline < 04.00: there never was an offset
        return 0.0
    if dark_dn is None:
        raise RadiometricOffsetError(
            f"{scene}: offset {declared} declared but no pixel statistic to check it"
        )
    if dark_dn < REMOVED_BELOW:
        return 0.0
    if dark_dn > PRESENT_ABOVE and not flag_removed:
        return declared
    if dark_dn <= PRESENT_ABOVE and flag_removed:  # bright scene: the pixels do not contradict the flag
        return 0.0
    raise RadiometricOffsetError(
        f"{scene}: cannot tell whether the radiometric offset ({declared}) is still in the pixels "
        f"(0.1th percentile of blue DN = {dark_dn:.0f}, archive flag = {flag_removed})"
    )
