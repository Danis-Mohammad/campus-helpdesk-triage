import re
import joblib
import os

BASE_DIR = os.path.dirname(__file__)
vectorizer = joblib.load(os.path.join(BASE_DIR, 'vectorizer.joblib'))
cat_model = joblib.load(os.path.join(BASE_DIR, 'cat_model.joblib'))
pri_model = joblib.load(os.path.join(BASE_DIR, 'pri_model.joblib'))

TEAM_MAPPING = {
    "network": "network", "residence": "facilities", "accounts": "accounts",
    "student": "student", "labs": "labs", "exams": "exams", "other": "",
}

# --- Safety floor: decided BEFORE the model and never discarded by the confidence check ---
EMERGENCY_WORDS = re.compile(
    r"\b(fire|smoke|spark(?:s|ing)?|short[-\s]?circuit|gas leak|electric(?:al)? shock|electrocut\w*|"
    r"trapped|fainted|unconscious|behosh|bleeding|vomiting|chest pain|ambulance|snake|"
    r"aag|dhuan|ulti|fas gaya|bimar|jal raha)\b", re.I)
WELFARE_WORDS = re.compile(
    r"\b(suicid\w*|end(?:ing)? my life|kill myself|self[-\s]?harm|(?<!anti-)(?<!anti )ragging|harass\w*|assault\w*)\b", re.I)
NEGATIONS = re.compile(r"\b(not urgent|no rush|non[-\s]?urgent|jaldi nahi|urgent nahi)\b", re.I)
LOCATION_PATTERN = re.compile(r"\b(room\s*\d+|block\s*[a-z0-9]+|m\d+|lab\s*\d+|hostel)\b", re.I)

HANDOFFS = {
    "network": "Check the switch port and Wi-Fi AP at {loc}. Confirm link is up and ping the gateway. Update student.",
    "residence": "Send a technician to {loc}. Inspect water/electric supply, take photos. Update student within 1 hour.",
    "accounts": "Pull fee record, confirm receipt, and share payment reference. Reply with corrected statement.",
    "student": "Verify enrollment details and issue requested document. Share counter/portal steps.",
    "labs": "Inspect workstation at {loc}. Log fault, check login server. Confirm availability for student.",
    "exams": "Check exam record. Confirm document or timeline. Notify student.",
    "other": "Call student to clarify request, then route to correct team. Location: {loc}.",
}

def suggest(subject, location, text, current=None):
    combined = f"{subject} {text}"
    emergency = EMERGENCY_WORDS.search(combined)
    welfare = WELFARE_WORDS.search(combined)

    # Welfare / harassment wording: never auto-route or auto-reply. A human must act now.
    if welfare:
        return {"category": "student", "priority": "high", "team": "", "escalate": True,
                "handoff": "WELFARE CONCERN - escalate to the duty officer / counselling contact now. Do not leave in the queue.",
                "reason": f"Safety rule: welfare/harassment wording ('{welfare.group(0)}'). Needs a human immediately.",
                "reply": ""}

    vec = vectorizer.transform([combined])
    cat_probs = cat_model.predict_proba(vec)[0]
    pri_probs = pri_model.predict_proba(vec)[0]
    cat_idx, pri_idx = cat_probs.argmax(), pri_probs.argmax()
    category, priority = str(cat_model.classes_[cat_idx]), str(pri_model.classes_[pri_idx])
    cat_conf = float(cat_probs[cat_idx])

    reason = f"Model confidence: {cat_conf:.0%}. "
    if emergency:
        priority = "high"
        reason += f"Safety rule: emergency keyword '{emergency.group(0)}'. "
    elif NEGATIONS.search(combined):
        priority = "low" if priority == "high" else priority
        reason += "Safety rule: negation handled ('not urgent'). "

    # Low confidence blanks CATEGORY/TEAM only. The safety floor on priority is never discarded.
    if cat_conf < 0.40:
        return {"category": "", "priority": "high" if emergency else "", "team": "", "handoff": "",
                "escalate": bool(emergency),
                "reason": reason + ("Category unclear - route manually, but treat as URGENT." if emergency
                                    else "Low confidence. Please route manually."),
                "reply": ""}

    loc_match = LOCATION_PATTERN.search(combined)
    resolved_loc = location or (loc_match.group(0) if loc_match else "reported location")
    team = TEAM_MAPPING.get(category, "")
    handoff = HANDOFFS.get(category, HANDOFFS["other"]).format(loc=resolved_loc)
    return {"category": category, "priority": priority, "team": team, "handoff": handoff,
            "escalate": bool(emergency), "reason": reason,
            "reply": f"Thanks for reporting this. Our {team or 'support'} team is looking into {resolved_loc}."}
