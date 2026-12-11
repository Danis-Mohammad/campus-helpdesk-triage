import re

CATEGORY_DEFS = {
    "network": {
        "label": "Network", "team": "network",
        "words": ["wifi", "wi-fi", "internet", "ethernet", "router", "network", "signal", "connection", "band"],
    },
    "residence": {
        "label": "Hostel & Mess", "team": "facilities",
        "words": ["hostel", "mess", "warden", "laundry", "lift", "water", "paani", "bimar", "sick",
                  "khana", "food", "room", "bathroom", "tap", "floor"],
    },
    "accounts": {
        "label": "Accounts", "team": "accounts",
        "words": ["fee", "fees", "accounts", "scholarship", "instalment", "installment", "receipt", "payment"],
    },
    "student": {
        "label": "Student Office", "team": "student",
        "words": ["id card", "student office", "bus pass", "bonafide", "certificate", "document"],
    },
    "lab": {
        "label": "Labs", "team": "labs",
        "words": ["lab", "practical", "workstation", "computer", "terminal"],
    },
    "exams": {
        "label": "Exams", "team": "exams",
        "words": ["exam", "hall ticket", "timetable", "roll number", "marks", "result"],
    },
    "other": {"label": "Other", "team": "", "words": []},
}

HIGH = ["urgent", "emergency", "asap", "immediately", "turant", "abhi", "jaldi",
        "bimar", "sick", "injury", "injured", "hospital", "fire", "flood", "accident",
        "no water", "paani nahi", "power cut", "bijli"]
MEDIUM = ["stopped", "broken", "can't open", "cannot open", "won't open", "doesn't open",
          "not working", "band", "kharab", "failing", "leak", "leaking", "stuck",
          "drop", "dropping", "noise", "grinding"]
NEGATIONS = [
    r"\bnot urgent\b", r"\bnon[-\s]?urgent\b", r"\bisn'?t urgent\b",
    r"\bno rush\b", r"\bjaldi nahi\b", r"\burgent nahi\b", r"\bnot an emergency\b",
]

LOCATION_PATTERNS = [
    re.compile(r"\broom\s*[#:]?\s*([A-Z]?\d{1,4})\b", re.I),
    re.compile(r"\bblock\s+([A-Z0-9]+)\b", re.I),
    re.compile(r"\b(M\d{1,3})\b"),
    re.compile(r"\blab\s+(\d+)\b", re.I),
    re.compile(r"\bworkstation\s+(\d+)\b", re.I),
    re.compile(r"\b(\d+(?:st|nd|rd|th)\s+floor)\b", re.I),
]

HANDOFFS = {
    "network":    "Check the switch port and Wi-Fi access point near {loc}. Confirm the link is up, ping the gateway, and note any recent AP changes. Call {sender} back with an ETA.",
    "residence":  "Send a facilities technician to {loc}. Inspect water and electricity supply, take photos, and escalate if safety is involved. Update {sender} within the hour.",
    "accounts":   "Pull {sender}'s fee record, confirm the receipt, and share the payment reference. Reply with the corrected statement.",
    "student":    "Verify {sender}'s enrollment details and issue the requested document. Share the counter or portal steps with the student.",
    "lab":        "Inspect the workstation at {loc}. Log the fault, check the login server, and confirm availability for the student's next session.",
    "exams":      "Check {sender}'s exam record. Confirm the document or timeline, and notify the student in writing.",
    "other":      "Call {sender} to clarify the request, then route this ticket to the correct team. Note the location as {loc}.",
}

REPLIES = {
    "network":    "Thanks for reporting this. Network Services is checking the connection near {loc} and will update you {eta}.",
    "residence":  "Thanks for flagging this. Facilities is sending a technician to {loc}. You'll hear back {eta}.",
    "accounts":   "We've shared your fee record with the Accounts Office. Expect a reply {eta}.",
    "student":    "Student Services is checking your details. Expect a response {eta}.",
    "lab":        "Lab Support is checking {loc}. We'll confirm when it's usable — expect a response {eta}.",
    "exams":      "Exam Cell is reviewing your case and will reply {eta}.",
    "other":      "Thanks for getting in touch. A desk staff member will follow up {eta}.",
}


def _hits(text, words):
    return [w for w in words if re.search(rf"\b{re.escape(w)}\b", text)]


def _location(text):
    for pattern in LOCATION_PATTERNS:
        match = pattern.search(text)
        if match:
            return match.group(0)
    return ""


def category_for(text):
    lowered = text.lower()
    best, score = "other", 0
    for key, definition in CATEGORY_DEFS.items():
        hits = _hits(lowered, definition["words"])
        if len(hits) > score:
            best, score = key, len(hits)
    return best


def priority_for(text):
    lowered = text.lower()
    negated = any(re.search(pattern, lowered) for pattern in NEGATIONS)
    high = _hits(lowered, HIGH)
    medium = _hits(lowered, MEDIUM)
    if negated:
        if medium:
            return "medium", f"Negation detected; matched {', '.join(medium[:2])}."
        return "low", "Marked not urgent."
    if high:
        return "high", f"Matched {', '.join(high[:2])}."
    if medium:
        return "medium", f"Matched {', '.join(medium[:2])}."
    return "low", "No urgency signal found."


def suggest(subject, location, text, current=None):
    category = category_for(text)
    priority, reason = priority_for(text)
    team = CATEGORY_DEFS[category]["team"]
    resolved_location = location or _location(text) or "the reported location"
    sender = "the student"
    handoff = HANDOFFS.get(category, HANDOFFS["other"]).format(loc=resolved_location, sender=sender)
    eta = {"high": "the next hour", "medium": "today", "low": "within two working days"}[priority]
    reply = REPLIES.get(category, REPLIES["other"]).format(loc=resolved_location, sender=sender, eta=eta)
    return {
        "category": category,
        "priority": priority,
        "team": team,
        "handoff": handoff[:600],
        "reason": reason,
        "reply": reply[:1200],
    }