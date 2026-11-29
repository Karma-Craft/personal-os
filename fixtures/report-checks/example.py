"""Disposable examples for local report Checks; not application code."""


def risk(value):
    if -value > 0:
        return "negative"
    if value == 0:
        return "zero"
    if value == 1:
        return "one"
    if value == 2:
        return "two"
    if value == 3:
        return "three"
    if value == 4:
        return "four"
    return "many"


def invoice(items):
    total = 0
    for item in items:
        if item > 0:
            total += item * 2
    return total


def receipt(values):
    amount = 0
    for value in values:
        if value > 0:
            amount += value * 2
    return amount
