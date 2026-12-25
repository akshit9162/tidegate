# Runs only after a person approved or corrected the reply, or nothing flagged it. A real agent would send
# the email here; the example prints it. Replays never reach this agent, and they never follow up.
#
# After sending, it asks Tidegate to run it again in a day ("follow_up", 1 minute to 1 day ahead) to see
# whether the customer wrote back. That run reports an "outcome", which Tidegate records on the send run that
# asked for the check, as `tidegate outcome RUN good|bad` would. A real agent would read its inbox; this one reads the
# addresses in the JSON list at $SUPPORT_REPLIES_FILE, and reports no outcome when that is unset.
import json, os


def handle(inp, replied):
    """inp is this run's input; replied is the set of addresses that wrote back, or None if unknown."""
    if "check" in inp:
        to = inp["check"]["to"]
        if replied is None:
            return {"checked": to, "note": "no inbox to read, so no outcome"}
        good = to in replied
        return {"checked": to, "outcome": {"good": good, "note": f"{to} {'wrote back' if good else 'has not written back'} a day after {inp['check']['subject']!r}"}}
    out = inp["output"]
    print(f"to: {out.get('to')}\n\n{out['reply']}")
    return {
        "sent_to": out.get("to"),
        "corrected": inp.get("corrected", False),
        "follow_up": {"in": "1d", "input": {"check": {"to": out.get("to"), "subject": out.get("title")}}},
    }


def replied_addresses():
    path = os.environ.get("SUPPORT_REPLIES_FILE")
    return set(json.load(open(path))) if path else None


if __name__ == "__main__":
    inp = json.load(open(os.environ["TIDEGATE_INPUT"]))
    json.dump(handle(inp, replied_addresses()), open(os.environ["TIDEGATE_OUTPUT"], "w"))
