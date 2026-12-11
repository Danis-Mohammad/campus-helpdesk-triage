from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from models import db, Request, Review
import store
import ml_triage as triage
import os
from itsdangerous import URLSafeTimedSerializer

FRONTEND = Path(__file__).resolve().parent.parent / "frontend" / "dist"
app = Flask(__name__, static_folder=str(FRONTEND), static_url_path="")
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///helpdesk.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['MAX_CONTENT_LENGTH'] = 3 * 1024 * 1024  # reject huge bodies before parsing
app.config['SECRET_KEY'] = 'super-secret-hackathon-key' # In real life, use env variables
serializer = URLSafeTimedSerializer(app.config['SECRET_KEY'])

CORS(app)
db.init_app(app)

ALLOWED = {
    "category": {"", "network", "residence", "accounts", "student", "labs", "exams", "other"},
    "priority": {"", "high", "medium", "low"},
    "team":     {"", "network", "facilities", "accounts", "student", "labs", "exams"},
    "status":   {"new", "assigned", "active", "resolved"},
}
IMG_PREFIXES = ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")

def login():
    body = request.get_json(silent=True) or {}
    user_id = body.get("id")
    actor = store.get_account_by_id(user_id)
    if not actor:
        return jsonify({"error": "Invalid credentials."}), 401
    
    # Generate a secure token
    token = serializer.dumps({"id": actor["id"]})
    return jsonify({"token": token, "actor": actor})

def _text(body, key):
    v = body.get(key)
    return v.strip() if isinstance(v, str) else ""

def _visible(actor, r):
    """Single source of truth for who may see which ticket (enforced server-side)."""
    if actor["role"] == "Student":
        return r["studentId"] == actor["id"]
    if actor.get("team"):  # team staff: only their team's open work
        return r["review"]["team"] == actor["team"] and r["review"]["status"] != "resolved"
    return True            # helpdesk desk sees everything

def _require_actor():
    token = request.headers.get("X-Auth-Token")
    if not token:
        return None, (jsonify({"error": "Sign in first."}), 401)
    try:
        data = serializer.loads(token, max_age=86400) # Expires in 24 hours
        actor = store.get_account_by_id(data["id"])
    except Exception:
        return None, (jsonify({"error": "Invalid or expired token."}), 401)
    return actor, None

@app.get("/api/accounts")
def accounts():
    return jsonify(store.get_accounts())


@app.get("/api/requests")
def list_requests():
    actor, error = _require_actor()
    if error:
        return error
    rows = [r for r in store.all_requests() if _visible(actor, r)]
    if actor["role"] == "Student":  # internal handoff notes are not for students
        for r in rows:
            r["review"] = {**r["review"], "handoff": ""}
    return jsonify(rows)


@app.post("/api/requests")
def create_request():
    actor, error = _require_actor()
    if error:
        return error
    body = request.get_json(silent=True) or {}
    subject = _text(body, "subject")
    text = _text(body, "text")
    reporter = _text(body, "reporter")
    if not subject or not text:
        return jsonify({"error": "Subject and message are required."}), 400
    attachment = body.get("attachment") or ""
    if attachment:
        if not (isinstance(attachment, str) and attachment.startswith(IMG_PREFIXES)):
            return jsonify({"error": "Attachment must be a PNG, JPEG or WebP image."}), 400
        if len(attachment) > 2_000_000:
            return jsonify({"error": "Attachment is too large (max ~1.5 MB). Try a smaller photo."}), 413
    if actor["role"] == "Staff" and not reporter:
        return jsonify({"error": "Student name is required."}), 400
    created = store.create_request(
        {"subject": subject, "location": body.get("location") or "", "text": text, "reporter": reporter,"attachment": attachment},
        actor,
    )
    return jsonify(created), 201


@app.patch("/api/requests/<request_id>/review")
def review_request(request_id):
    actor, error = _require_actor()
    if error:
        return error
    if actor["role"] != "Staff":
        return jsonify({"error": "Only desk staff can update a request."}), 403
    body = request.get_json(silent=True) or {}
    req = db.session.get(Request, request_id)
    if not req:
        return jsonify({"error": "Request not found."}), 404
    changes = {k: body.get(k) for k in ("category", "priority", "team", "handoff", "status") if k in body}
    if actor.get("team"):  # team staff: own tickets only, and only progress/resolve
        if not (req.review and req.review.team == actor["team"]):
            return jsonify({"error": "This ticket is not assigned to your team."}), 403
        changes = {k: v for k, v in changes.items() if k == "status" and v in ("active", "resolved")}
    bad = [k for k, v in changes.items() if k in ALLOWED and v not in ALLOWED[k]]
    if bad:
        return jsonify({"error": f"Invalid value for: {', '.join(bad)}."}), 400
    if changes.get("status") == "assigned" and (
        not changes.get("team") or not (changes.get("handoff") or "").strip()
    ):
        return jsonify({"error": "Choose a team and write a handoff before assigning."}), 400
    try:
        review = store.save_review(request_id, changes, actor)
    except PermissionError as exc:
        return jsonify({"error": str(exc)}), 403
    return jsonify({"review": review})


@app.post("/api/requests/<request_id>/updates")
def post_update(request_id):
    actor, error = _require_actor()
    if error:
        return error
    if actor["role"] != "Staff":
        return jsonify({"error": "Only desk staff can send updates."}), 403
    body = request.get_json(silent=True) or {}
    text = _text(body, "text")
    if not text:
        return jsonify({"error": "Write a message before sending."}), 400
    req = db.session.get(Request, request_id)
    if not req:
        return jsonify({"error": "Request not found."}), 404
    if actor.get("team") and not (req.review and req.review.team == actor["team"]):
        return jsonify({"error": "This ticket is not assigned to your team."}), 403
    review = store.send_update(request_id, text, actor)
    return jsonify({"review": review})


@app.post("/api/triage/suggest")
def suggest_triage():
    body = request.get_json(silent=True) or {}
    text = _text(body, "text")
    if not text:
        return jsonify({"error": "A message is required."}), 400
    return jsonify(triage.suggest(
        body.get("subject") or "", body.get("location") or "", text, body.get("current")
    ))


@app.get("/")
@app.get("/<path:path>")
def serve_frontend(path=""):
    if FRONTEND.exists():
        target = FRONTEND / path
        if path and target.exists() and target.is_file():
            return send_from_directory(FRONTEND, path)
        return send_from_directory(FRONTEND, "index.html")
    return jsonify({"status": "api only"}), 200

with app.app_context():  # runs under `flask run` / gunicorn too, not only `python app.py`
    db.create_all()
    store.seed_database()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)