from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException


def invalid(message: str):
    raise HTTPException(422, message)


def minor_units(amount: Decimal, precision: int) -> int:
    scaled = amount.scaleb(precision)
    if scaled != scaled.to_integral_value():
        invalid(f"This currency allows up to {precision} decimal places.")
    return int(scaled)


def interest(principal: int, rate: Decimal, days: int) -> int:
    value = Decimal(principal) * rate * days / Decimal(36500)
    return int(value.to_integral_value(rounding=ROUND_HALF_UP))


def split_amount(total: int, method: str, values: dict[str, Decimal], precision: int):
    if method == "exact":
        shares = {name: minor_units(value, precision) for name, value in values.items()}
        if sum(shares.values()) != total:
            invalid("Exact shares must add up to the expense.")
        return shares

    weights = {name: Decimal(1) for name in values} if method == "equal" else values
    weight_sum = sum(weights.values())
    if not weight_sum or (method == "percentage" and weight_sum != 100):
        invalid(
            "Shares must have a positive weight and percentages must add up to 100."
        )
    quotas = {
        name: Decimal(total) * weight / weight_sum for name, weight in weights.items()
    }
    shares = {name: int(value) for name, value in quotas.items()}
    remainder_order = sorted(
        shares, key=lambda name: (-(quotas[name] - shares[name]), name)
    )
    for name in remainder_order[: total - sum(shares.values())]:
        shares[name] += 1
    return shares


def group_balances(members, entries):
    balances = dict.fromkeys(members, 0)
    reversed_ids = {
        entry.details["entry_id"] for entry in entries if entry.kind == "reversal"
    }
    for entry in entries:
        if entry.id in reversed_ids:
            continue
        if entry.kind == "expense":
            for name, amount in entry.details["payers"].items():
                balances[name] += amount
            for name, amount in entry.details["shares"].items():
                balances[name] -= amount
        elif entry.kind == "settlement":
            balances[entry.details["sender"]] += entry.details["amount"]
            balances[entry.details["recipient"]] -= entry.details["amount"]
    return balances


def simplify(balances):
    creditors = [[name, amount] for name, amount in balances.items() if amount > 0]
    debtors = [[name, -amount] for name, amount in balances.items() if amount < 0]
    transfers = []
    while creditors and debtors:
        creditor, debtor = creditors[-1], debtors[-1]
        amount = min(creditor[1], debtor[1])
        transfers.append(
            {"sender": debtor[0], "recipient": creditor[0], "amount": amount}
        )
        creditor[1] -= amount
        debtor[1] -= amount
        if creditor[1] == 0:
            creditors.pop()
        if debtor[1] == 0:
            debtors.pop()
    return transfers
