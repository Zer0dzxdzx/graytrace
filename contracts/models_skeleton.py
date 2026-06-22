"""Deprecated contract skeleton.

The v0 contract has been split into:

- contracts/enums.py
- contracts/models.py
- contracts/errors.py

This module is intentionally not importable. Keeping executable draft models in
the package would create a second contract source of truth and can bypass the
RawIntel public/internal split.
"""

raise ImportError(
    "contracts.models_skeleton is deprecated; import contracts.models, "
    "contracts.enums, or contracts.errors instead."
)
