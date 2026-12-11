from flask_sqlalchemy import SQLAlchemy
import json

db = SQLAlchemy()

class Request(db.Model):
    __tablename__ = 'requests'
    id = db.Column(db.String, primary_key=True)
    subject = db.Column(db.String, nullable=False)
    location = db.Column(db.String, default="")
    text = db.Column(db.Text, nullable=False)
    sender = db.Column(db.String, nullable=False)
    studentId = db.Column(db.String, nullable=False)
    channel = db.Column(db.String, nullable=False)
    receivedAt = db.Column(db.String, nullable=False)
    attachment = db.Column(db.Text, default="")

    # Relationship to Review
    review = db.relationship('Review', backref='request', uselist=False, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id, "subject": self.subject, "location": self.location,
            "text": self.text, "sender": self.sender, "studentId": self.studentId,
            "channel": self.channel, "receivedAt": self.receivedAt,
            "attachment": self.attachment,
            "review": self.review.to_dict() if self.review else self._default_review()
        }

    def _default_review(self):
        return {"category": "", "priority": "", "team": "", "handoff": "", "status": "new", "updates": [], "firstResponseAt": ""}

class Review(db.Model):
    __tablename__ = 'reviews'
    id = db.Column(db.Integer, primary_key=True)
    request_id = db.Column(db.String, db.ForeignKey('requests.id'), nullable=False, unique=True)
    category = db.Column(db.String, default="")
    priority = db.Column(db.String, default="")
    team = db.Column(db.String, default="")
    handoff = db.Column(db.Text, default="")
    status = db.Column(db.String, default="new")
    firstResponseAt = db.Column(db.String, default="")
    # Store the updates array as a JSON string
    updates_json = db.Column(db.Text, default="[]")

    def to_dict(self):
        return {
            "category": self.category, "priority": self.priority, "team": self.team,
            "handoff": self.handoff, "status": self.status,
            "firstResponseAt": self.firstResponseAt,
            "updates": json.loads(self.updates_json) if self.updates_json else []
        }

class User(db.Model):
    __tablename__ = 'users'
    id = db.Column(db.String, primary_key=True)
    name = db.Column(db.String, nullable=False)
    role = db.Column(db.String, nullable=False) # "Student" or "Staff"
    team = db.Column(db.String, default="")     # e.g., "network", "facilities" (empty for students)
    label = db.Column(db.String, nullable=False)

    def to_dict(self):
        return {
            "id": self.id, "name": self.name, "role": self.role, 
            "team": self.team, "label": self.label
        }