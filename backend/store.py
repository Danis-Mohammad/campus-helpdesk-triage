import uuid
import os
import json
from datetime import datetime, timezone, timedelta
from sqlalchemy import func
from models import db, Request, Review, User

def seed_database():
    """Runs only if the DB is empty. Populates Users and the 40 messages."""
    
    # 1. Seed the Users Table
    if not User.query.first():
        print("Creating default users...")
        users = [
            # Helpdesk (Sees everything, does the AI triage)
            User(id="staff", name="Meghna Rao", role="Staff", team="", label="Meghna Rao · Helpdesk Triage"),
            
            # Team Staff (Only see tickets routed to their team)
            User(id="network", name="Ravi Kumar", role="Staff", team="network", label="Ravi Kumar · Network Team"),
            User(id="facilities", name="Priya Singh", role="Staff", team="facilities", label="Priya Singh · Facilities Team"),
            User(id="accounts", name="Anil Gupta", role="Staff", team="accounts", label="Anil Gupta · Accounts Office"),
            User(id="student", name="Neha Sharma", role="Staff", team="student", label="Neha Sharma · Student Office"),
            User(id="labs", name="Vikram Reddy", role="Staff", team="labs", label="Vikram Reddy · Lab Support"),
            User(id="exams", name="Kiran Desai", role="Staff", team="exams", label="Kiran Desai · Exam Cell"),
            
            # Students
            User(id="aman", name="Aman Verma", role="Student", team="", label="Aman Verma · Student"),
            User(id="sara", name="Sara Khan", role="Student", team="", label="Sara Khan · Student"),
        ]
        db.session.add_all(users)
        db.session.commit()

    # 2. Seed the Requests Table
    if Request.query.first():
        print("Database already has requests. Skipping seed.")
        return 

    seed_path = os.path.join(os.path.dirname(__file__), 'seed.json')
    try:
        with open(seed_path, 'r') as f:
            rows = json.load(f)
            print(f"✅ Successfully loaded {len(rows)} seed messages.")
    except FileNotFoundError:
        print("❌ ERROR: Could not find seed.json! Make sure it is in the backend folder.")
        return

    # Create a lookup dictionary from the SQL database
    student_lookup = {u.name.lower(): u.id for u in User.query.filter_by(role="Student").all()}
    
    now = datetime.now(timezone.utc)
    time_offsets = [
        30, 120, 1440, 300, 10, 150, 60, 240, 500, 1000, 
        2000, 3000, 4000, 100, 50, 800, 1200, 2200, 3500, 4100,
        20, 45, 90, 180, 360, 720, 1080, 1500, 1800, 2100,
        2500, 2800, 3100, 3300, 3600, 3800, 3900, 4000, 4200, 4300
    ]

    for i, row in enumerate(rows):
        offset = time_offsets[i] if i < len(time_offsets) else 60
        fake_time = (now - timedelta(minutes=offset)).isoformat().replace("+00:00", "Z")
        
        req = Request(
            id=row["id"], subject=row.get("subject", row["text"][:78]),
            location=row.get("location", ""), text=row["text"],
            sender=row["sender"], studentId=student_lookup.get(row["sender"].lower(), ""),
            channel="Imported message", receivedAt=fake_time
        )
        db.session.add(req)
    db.session.commit()
    print("✅ Database seeded successfully!")

def get_accounts():
    """Returns all users from the SQL database for the Sign-In screen."""
    return [u.to_dict() for u in User.query.all()]

def get_account_by_id(user_id):
    """Finds a specific user in the SQL database."""
    user = User.query.get(user_id)
    return user.to_dict() if user else None

def all_requests():
    return [r.to_dict() for r in Request.query.all()]

def create_request(fields, actor):
    staff = actor["role"] == "Staff"
    req_id = "REQ-" + uuid.uuid4().hex[:8].upper()
    
    # Find the student in the database by name
    reporter_name = fields.get("reporter") or ""
    student = (User.query.filter(func.lower(User.name) == reporter_name.lower(), User.role == "Student").first()
               if staff and reporter_name else None)
    
    req = Request(
        id=req_id, subject=fields["subject"], location=fields.get("location", ""),
        text=fields["text"], attachment=fields.get("attachment", ""),
        sender=(student.name if student else (reporter_name if staff else actor["name"])) or actor["name"],
        studentId=student.id if student else ("" if staff else actor["id"]),
        channel="Desk intake" if staff else "Student portal",
        receivedAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    )
    db.session.add(req)
    
    # Create an empty review for the new request
    db.session.add(Review(request_id=req_id))
    db.session.commit()
    return req.to_dict()

def save_review(request_id, changes, actor):
    if actor["role"] != "Staff":
        raise PermissionError("Only desk staff can update a request.")
        
    review = Review.query.filter_by(request_id=request_id).first()
    if not review:
        review = Review(request_id=request_id)
        db.session.add(review)

    for key in ("category", "priority", "team", "handoff", "status", "firstResponseAt"):
        if key in changes and changes[key] is not None:
            setattr(review, key, changes[key])
            
    # AUTO-UPGRADE SAFETY NET
    if review.team and review.handoff and review.status == "new":
        review.status = "assigned"

    db.session.commit()
    return review.to_dict()

def send_update(request_id, text, actor):
    if actor["role"] != "Staff":
        raise PermissionError("Only desk staff can send updates.")
        
    review = Review.query.filter_by(request_id=request_id).first()
    if not review:
        review = Review(request_id=request_id)
        db.session.add(review)

    if not review.firstResponseAt:
        review.firstResponseAt = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    updates = json.loads(review.updates_json or "[]")
    updates.append({
        "text": text, "author": actor["name"],
        "at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    })
    review.updates_json = json.dumps(updates)
    
    db.session.commit()
    return review.to_dict()