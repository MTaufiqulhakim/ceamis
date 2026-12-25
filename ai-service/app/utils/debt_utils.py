"""Defensive debt filtering and monthly DTI calculation shared across AI endpoints."""

from __future__ import annotations

import math
from datetime import date, datetime
from typing import Any

UNPAID_LIABILITY_TYPES = {"utang", "hutang", "payable"}
PAID_STATUSES = {"lunas", "paid"}


def is_unpaid_liability(debt: dict[str, Any]) -> bool:
    """Return True if a FinancialDebt row represents an active unpaid liability (ID or EN)."""
    debt_type = str(debt.get("type") or "").strip().lower()
    debt_status = str(debt.get("status") or "").strip().lower()
    return debt_type in UNPAID_LIABILITY_TYPES and debt_status not in PAID_STATUSES


def _parse_due_date(raw: Any) -> date | None:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    try:
        text = str(raw).strip()
        if len(text) >= 10:
            return date.fromisoformat(text[:10])
    except ValueError:
        return None
    return None


def compute_monthly_dti(
    debts: list[dict[str, Any]],
    monthly_income: float,
    today: date | None = None,
) -> float:
    """Compute bounded [0.0, 1.0] monthly debt-to-income ratio from FinancialDebt rows.

    - Future dueDate: spread amount over max(1, ceil(days_until_due / 30)) months.
    - Overdue or undated debt: spread over a conservative 3-month window (amount / 3).
    """
    if not monthly_income or monthly_income <= 0:
        return 0.0

    ref_today = today or date.today()
    total_monthly_obligation = 0.0

    for debt in debts or []:
        if not is_unpaid_liability(debt):
            continue
        try:
            amount = float(debt.get("amount") or 0.0)
        except (TypeError, ValueError):
            continue
        if amount <= 0:
            continue

        due = _parse_due_date(debt.get("dueDate") or debt.get("due_date"))
        if due is not None:
            days_left = (due - ref_today).days
            if days_left > 0:
                months_remaining = max(1, math.ceil(days_left / 30))
                total_monthly_obligation += amount / months_remaining
            else:
                total_monthly_obligation += amount / 3.0
        else:
            total_monthly_obligation += amount / 3.0

    ratio = total_monthly_obligation / float(monthly_income)
    return round(min(1.0, max(0.0, ratio)), 4)
